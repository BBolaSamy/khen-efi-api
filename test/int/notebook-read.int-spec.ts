import { keptFastOn, metanoiasApply } from '../../src/platform/time/coptic';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-014 read a day', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = () => cairoToday();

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

  /** A signed-in guardian with one child enrolled in the primary program. */
  async function child(name = 'مينا عادل') {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: name, stage: 'primary', role: 'guardian' })
      .expect(201);
    return { ...me, profileId };
  }

  const readDay = (bearer: string, profileId: string, day: string) =>
    http(app).get(`/v1/profiles/${profileId}/days/${day}`).set('Authorization', bearer);

  it('returns today with every item at 0, editable, not complete, with a progress block', async () => {
    const c = await child();
    const res = await readDay(c.bearer, c.profileId, today()).expect(200);
    expect(res.body).toMatchObject({ day: today(), editable: true, complete: false });
    expect(res.body.items).toHaveLength(11);
    expect(res.body.items[0]).toEqual({
      key: 'prayer_prime',
      type: 'check',
      target: 1,
      value: 0,
      core: true,
    });
    expect(res.body.items.every((i: { value: number }) => i.value === 0)).toBe(true);
    expect(res.body.progress).toEqual({
      streak: 0,
      longest_streak: 0,
      level: 1,
      part: 1,
      complete_days: 0,
      days_needed: 120,
      streak_milestone: null,
      tree: {
        stage: 0,
        shape: null,
        shape_part: null,
        shape_parts: null,
        endures_days: null,
        days_on_tree: 0,
        next_stage_from: null,
        thirst: { level: 0, state: 'none', hours: null, since: null, dies_at: null },
        thirsty: false,
        fruits: 0,
        branches: 0,
        dead: false,
        planted_on: null,
      },
    });
  });

  it('shows stored marks, and a day past the late-mark window is not editable', async () => {
    const c = await child();
    const past = addDays(today(), -2);
    const version = await owner.programVersion.findFirstOrThrow({
      where: { program: { stage: 'primary' } },
    });
    await asSystem(owner, DEV_TENANT_ID, (tx) =>
      tx.dayLog.create({
        data: {
          tenantId: DEV_TENANT_ID,
          profileId: c.profileId,
          day: dayToDate(past),
          programVersionId: version.id,
          marks: { prayer_prime: 1, bible: 2, prayer_compline: 1, metanoia: 5 },
          complete: true,
        },
      }),
    );
    const res = await readDay(c.bearer, c.profileId, past).expect(200);
    expect(res.body).toMatchObject({ day: past, editable: false, complete: true });
    const values = Object.fromEntries(
      res.body.items.map((i: { key: string; value: number }) => [i.key, i.value]),
    );
    // Metanoias and the fast show on the days the church's calendar asks them (S-089).
    expect(values).toMatchObject({ prayer_prime: 1, bible: 2 });
    expect(values.metanoia).toBe(metanoiasApply(past) ? 5 : undefined);
    expect(values.fasting).toBe(keptFastOn(past) ? 0 : undefined);
  });

  it('draws a past day with the version that was in force that day', async () => {
    const c = await child();
    const program = await owner.program.findUniqueOrThrow({
      where: { stage: 'primary' },
      include: { versions: true },
    });
    const v1 = program.versions[0]!;
    const definition = v1.definition as { items: { key: string }[] };
    const v2 = await owner.programVersion.create({
      data: {
        programId: program.id,
        version: 100, // a test-only version, removed at the end
        definition: {
          ...(v1.definition as object),
          items: [...definition.items, { key: 'psalm', type: 'check', target: 1, core: false }],
        },
      },
    });
    const twoDaysAgo = addDays(today(), -2);
    await asSystem(owner, DEV_TENANT_ID, (tx) =>
      tx.dayLog.create({
        data: {
          tenantId: DEV_TENANT_ID,
          profileId: c.profileId,
          day: dayToDate(twoDaysAgo),
          programVersionId: v2.id,
        },
      }),
    );
    try {
      const old = await readDay(c.bearer, c.profileId, twoDaysAgo).expect(200);
      expect(old.body.items.map((i: { key: string }) => i.key)).toContain('psalm');
      // Today follows the enrollment, still on version 1.
      const now = await readDay(c.bearer, c.profileId, today()).expect(200);
      expect(now.body.items.map((i: { key: string }) => i.key)).not.toContain('psalm');
    } finally {
      // Versions are immutable at runtime; the test removes its own as the table owner.
      await asSystem(owner, DEV_TENANT_ID, (tx) => tx.dayLog.deleteMany({}));
      await owner.$executeRaw`ALTER TABLE program_version DISABLE TRIGGER program_version_immutable`;
      await owner.programVersion.delete({ where: { id: v2.id } });
      await owner.$executeRaw`ALTER TABLE program_version ENABLE TRIGGER program_version_immutable`;
    }
  });

  it('refuses a future day and a malformed one with 422 validation_failed', async () => {
    const c = await child();
    const future = await readDay(c.bearer, c.profileId, addDays(today(), 1)).expect(422);
    expect(future.body.error.code).toBe('validation_failed');
    expect(future.body.error.details.fields[0].field).toBe('day');
    await readDay(c.bearer, c.profileId, '2026-02-30').expect(422);
    await readDay(c.bearer, c.profileId, 'today').expect(422);
  });

  it("answers 403 for another account's profile", async () => {
    const mine = await child('مينا عادل');
    const theirs = await child('بولا سمير');
    const res = await readDay(mine.bearer, theirs.profileId, today()).expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });
});
