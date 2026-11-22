import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-063 changing the level by hand', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let guardian: { bearer: string };
  let mina: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(200);
    await put('cohorts/class-4a', { name: 'رابعة', kind: 'class', study_year: 4 });
    await put('people/5512', personBody());
    for (const ref of ['900', '901']) {
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      );
    }
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view', 'set_rule'],
    });
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-4a',
      permissions: ['view'],
    });
    guardian = await signedInAccount(app, owner);
    mina = (
      await http(app)
        .post('/v1/profiles/join')
        .set('Authorization', guardian.bearer)
        .send({
          op_id: randomUUID(),
          name: 'مينا عادل فهيم',
          birth_date: '2015-03-14',
          phone: '01012345678',
        })
        .expect(200)
    ).body.profile_id;
    // Some complete days already counted toward the current part.
    await asSystem(owner, CHURCH_ID, (tx) =>
      tx.progress.upsert({
        where: { profileId: mina },
        update: { partCompleteDays: 17 },
        create: { tenantId: CHURCH_ID, profileId: mina, partCompleteDays: 17 },
      }),
    );
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const setLevel = (bearer: string, body: object) =>
    http(app)
      .put('/v1/people/5512/level')
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), ...body });

  it('sets level and part; level_since restarts and the part counts from zero', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await setLevel(servant, { level: 2, part: 1 }).expect(200);
    expect(res.body).toEqual({
      level: 2,
      part: 1,
      level_since: addDays(today, 1),
      complete_days: 0,
      days_needed: expect.any(Number),
    });
    await expect(
      stored((tx) => tx.enrollment.findFirstOrThrow({ where: { profileId: mina } })),
    ).resolves.toMatchObject({
      level: 2,
      part: 1,
      levelSince: dayToDate(addDays(today, 1)),
    });
    await expect(
      stored((tx) => tx.progress.findUniqueOrThrow({ where: { profileId: mina } })),
    ).resolves.toMatchObject({ partCompleteDays: 0 });
    const day = await http(app)
      .get(`/v1/profiles/${mina}/days/${today}`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(day.body.progress).toMatchObject({ level: 2, part: 1, complete_days: 0 });
  });

  it('the same op_id changes it once', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const opId = randomUUID();
    await setLevel(servant, { op_id: opId, level: 2, part: 1 }).expect(200);
    await setLevel(servant, { op_id: opId, level: 3, part: 2 }).expect(200);
    await expect(
      stored((tx) => tx.enrollment.findFirstOrThrow({ where: { profileId: mina } })),
    ).resolves.toMatchObject({ level: 2, part: 1 });
    await expect(
      stored((tx) => tx.accessLog.count({ where: { what: 'level_change' } })),
    ).resolves.toBe(2);
  });

  it('needs set_rule (403), and a level or part the program has (422)', async () => {
    const viewer = await servantSession(app, 'uid-901', '901');
    await setLevel(viewer, { level: 2, part: 1 }).expect(403);
    const servant = await servantSession(app, 'uid-900', '900');
    await setLevel(servant, { level: 99, part: 1 }).expect(422);
    await setLevel(servant, { level: 1, part: 99 }).expect(422);
  });

  it('is written to access_log and the owner is notified', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await setLevel(servant, { level: 2, part: 1 }).expect(200);
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
    await expect(
      stored((tx) => tx.accessLog.findFirstOrThrow({ where: { what: 'level_change' } })),
    ).resolves.toMatchObject({ profileId: mina, detail: '2.1' });
    const inbox = await http(app)
      .get(`/v1/profiles/${mina}/inbox`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(inbox.body.items).toContainEqual(
      expect.objectContaining({
        kind: 'level_changed',
        body: 'مينا، مستواك دلوقتي المستوى 2، الجزء 1',
      }),
    );
  });
});
