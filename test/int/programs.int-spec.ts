import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { parseDefinition } from '../../src/modules/programs/domain/definition';
import { TREE_V5 } from '../../src/modules/programs/domain/tree-rules';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-013 program of a stage', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(() => resetDatabase(owner));

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const programOf = (stage: string) => owner.program.findUniqueOrThrow({ where: { stage } });

  it('seeds one program per stage, each with valid versions 1 to 5', async () => {
    const programs = await owner.program.findMany({ include: { versions: true } });
    expect(programs.map((p) => p.stage).sort()).toEqual([
      'prep',
      'primary',
      'secondary',
      'servant',
      'university',
    ]);
    for (const program of programs) {
      // Version 4 (26 November 2026): a push reminder time per item (design section 13).
      expect(program.versions.map((v) => v.version).sort()).toEqual([1, 2, 3, 4, 5]);
      program.versions.forEach((v) => parseDefinition(structuredClone(v.definition)));
      // A copy: parsing fills defaults in, and the stored definitions are compared below.
      const v4 = parseDefinition(
        structuredClone(program.versions.find((v) => v.version === 4)?.definition),
      );
      expect(v4.items.find((i) => i.key === 'prayer_prime')?.reminder_time).toBe('06:00');
      expect(v4.items.find((i) => i.key === 'metanoia')?.reminder_time).toBeNull();
      expect(v4.notifications?.item_reminder).toBeTruthy();
      // Version 5 (27 November 2026): the owner's tree, published exactly as the code holds it.
      const v5 = program.versions.find((v) => v.version === 5)?.definition as {
        tree: unknown;
        items: unknown;
      };
      expect(v5.tree).toEqual(TREE_V5);
      expect(v5.items).toEqual(
        (program.versions.find((v) => v.version === 4)?.definition as { items: unknown }).items,
      );
      // Older versions are read with the same tree.
      const definition = parseDefinition(program.versions.find((v) => v.version === 2)?.definition);
      expect(definition.tree.stages).toEqual(TREE_V5.stages);
      expect(definition.tree).toMatchObject({
        thirst_levels: 15,
        fruit_after_streak: 0,
        branch_every_complete_days: 0,
        thirsty_after_missed_days: 1,
        dies_after_missed_days: 8,
      });
      expect(definition.items.map((i) => i.key)).toEqual(
        expect.arrayContaining(['prayer_prime', 'prayer_compline', 'bible', 'metanoia']),
      );
      expect(definition.levels).toMatchObject({ count: 8, parts_per_level: 3, days_per_part: 120 });
    }
  });

  it('refuses to change or delete a published version', async () => {
    const version = await owner.programVersion.findFirstOrThrow();
    await expect(
      owner.programVersion.update({ where: { id: version.id }, data: { version: 99 } }),
    ).rejects.toThrow(/immutable/);
    await expect(owner.programVersion.delete({ where: { id: version.id } })).rejects.toThrow(
      /immutable/,
    );
  });

  it('GET /v1/programs/{id} returns the current version with an ETag, and 304 when cached', async () => {
    const me = await signedInAccount(app, owner);
    const program = await programOf('primary');
    const res = await http(app)
      .get(`/v1/programs/${program.id}`)
      .set('Authorization', me.bearer)
      .expect(200);
    expect(res.body).toMatchObject({
      id: program.id,
      stage: 'primary',
      skin: 'skin_primary',
      version: 5,
    });
    expect(res.body.tree.stages).toHaveLength(30);
    expect(res.body.tree.stages[29]).toEqual({
      stage: 30,
      name: 'perennial_tree',
      part: 5,
      parts: 5,
      from_complete_days: 730,
      endures_days: 4,
    });
    expect(res.body.tree.thirst_levels).toBe(15);
    expect(res.body.items[0]).toEqual({
      key: 'prayer_prime',
      type: 'check',
      target: 1,
      core: true,
      reminder_time: '06:00',
    });
    expect(res.body.streak.milestones).toEqual({ first: [5, 15, 25], every: 10 });
    const etag = res.headers.etag as string;
    expect(etag).toBe(`"pv-${res.body.version_id}"`);

    const cached = await http(app)
      .get(`/v1/programs/${program.id}`)
      .set('Authorization', me.bearer)
      .set('If-None-Match', etag)
      .expect(304);
    expect(cached.text).toBe('');
  });

  it('answers 404 for an unknown program and 401 without a session', async () => {
    const me = await signedInAccount(app, owner);
    await http(app).get(`/v1/programs/${randomUUID()}`).set('Authorization', me.bearer).expect(404);
    await http(app).get('/v1/programs/not-a-uuid').set('Authorization', me.bearer).expect(404);
    await http(app)
      .get(`/v1/programs/${(await programOf('prep')).id}`)
      .expect(401);
  });

  it("enrolls a new profile in its stage's current version, and the picker shows it", async () => {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    const created = await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'يوحنا جرجس', stage: 'prep', role: 'self' })
      .expect(201);
    const prep = await programOf('prep');
    expect(created.body).toMatchObject({ stage: 'prep', program_id: prep.id });

    const list = await http(app).get('/v1/profiles').set('Authorization', me.bearer).expect(200);
    expect(list.body.items[0]).toMatchObject({ id: profileId, stage: 'prep', program_id: prep.id });

    const enrollments = await asSystem(owner, DEV_TENANT_ID, (tx) =>
      tx.enrollment.findMany({ include: { programVersion: true } }),
    );
    expect(enrollments).toHaveLength(1);
    expect(enrollments[0]).toMatchObject({ profileId, level: 1, part: 1 });
    expect(enrollments[0]?.programVersion.programId).toBe(prep.id);

    // The same op_id again enrolls nothing new.
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'يوحنا جرجس', stage: 'prep', role: 'self' })
      .expect(201);
    await expect(asSystem(owner, DEV_TENANT_ID, (tx) => tx.enrollment.count())).resolves.toBe(1);
  });
});
