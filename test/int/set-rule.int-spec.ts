import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
/** Bible only, three chapters, every day. */
const BIBLE_ONLY = Array.from({ length: 7 }, (_, weekday) => ({
  weekday,
  items: [{ key: 'bible', target: 3 }],
}));

describe('S-062 setting the rule', () => {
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
    await put('cohorts/class-5b', { name: 'خامسة', kind: 'class', study_year: 5 });
    await put('people/5512', personBody());
    const servants: Record<string, string> = {
      '900': 'بيشوي سمير حنا',
      '901': 'مارك فايز داود',
      '902': 'القس يوحنا فايز',
      '903': 'جورج نبيل عزيز',
    };
    for (const [ref, name] of Object.entries(servants)) {
      await put(
        `people/${ref}`,
        personBody({ name, study_year: null, family_ref: null, phones: {} }),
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
    await put('assignments/a-902', { kind: 'priest', person_ref: '902' });
    await put('assignments/a-903', {
      kind: 'servant',
      person_ref: '903',
      cohort_ref: 'class-5b',
      permissions: ['view', 'set_rule'],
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
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const getRule = (bearer: string, ref = '5512') =>
    http(app).get(`/v1/people/${ref}/rule`).set('Authorization', bearer);
  const putRule = (bearer: string, body: object, ref = '5512') =>
    http(app)
      .put(`/v1/people/${ref}/rule`)
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), effective_date: today, weekdays: BIBLE_ONLY, ...body });

  it("returns the rule in force, who set it, and the stage's items", async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await getRule(servant).expect(200);
    expect(res.body).toMatchObject({
      source: 'program',
      set_by: { kind: 'program', name: null },
      effective_date: null,
    });
    expect(res.body.weekdays).toHaveLength(7);
    expect(res.body.offered_items.map((i: { key: string }) => i.key)).toContain('bible');
  });

  it('sets a new version from today, with set_by; the day follows it; past days keep theirs', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const set = await putRule(servant, {}).expect(200);
    expect(set.body).toMatchObject({
      source: 'personal',
      effective_date: today,
      set_by: { kind: 'account', name: 'بيشوي سمير حنا' },
    });
    const day = await http(app)
      .get(`/v1/profiles/${mina}/days/${today}`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(day.body.items.map((i: { key: string; target: number }) => [i.key, i.target])).toEqual([
      ['bible', 3],
    ]);
    const yesterday = await http(app)
      .get(`/v1/profiles/${mina}/days/${addDays(today, -1)}`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(yesterday.body.items.length).toBeGreaterThan(1);
  });

  it('the same op_id once; the latest version is the one in force', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const opId = randomUUID();
    await putRule(servant, { op_id: opId }).expect(200);
    await putRule(servant, { op_id: opId }).expect(200);
    await expect(stored((tx) => tx.ruleVersion.count())).resolves.toBe(1);
    const priest = await servantSession(app, 'uid-902', '902');
    const later = await putRule(priest, {
      weekdays: BIBLE_ONLY.map((w) => ({ ...w, items: [{ key: 'bible', target: 5 }] })),
    }).expect(200);
    expect(later.body.set_by.name).toBe('القس يوحنا فايز');
    expect((await getRule(servant).expect(200)).body.weekdays[0].items).toEqual([
      expect.objectContaining({ key: 'bible', target: 5 }),
    ]);
  });

  it('only items of the stage, and only today or later (422)', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await putRule(servant, {
      weekdays: BIBLE_ONLY.map((w) => ({ ...w, items: [{ key: 'tasbeha', target: 1 }] })),
    }).expect(422);
    await putRule(servant, { effective_date: addDays(today, -1) }).expect(422);
    await putRule(servant, { weekdays: BIBLE_ONLY.slice(0, 6) }).expect(422);
  });

  it('needs set_rule on that person: view alone or another class is 403; the priest sets a servant’s rule', async () => {
    const viewer = await servantSession(app, 'uid-901', '901');
    await getRule(viewer).expect(200);
    await putRule(viewer, {}).expect(403);
    const other = await servantSession(app, 'uid-903', '903');
    await putRule(other, {}).expect(403);
    await servantSession(app, 'uid-900', '900'); // his user puts him on the servant program
    const priest = await servantSession(app, 'uid-902', '902');
    const servantStageRule = await getRule(priest, '900').expect(200);
    const key = servantStageRule.body.offered_items[0].key as string;
    await putRule(
      priest,
      { weekdays: BIBLE_ONLY.map((w) => ({ ...w, items: [{ key, target: 1 }] })) },
      '900',
    ).expect(200);
  });

  it('the owner cannot change his own rule', async () => {
    await http(app)
      .put(`/v1/profiles/${mina}/rule`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), effective_date: today, weekdays: BIBLE_ONLY })
      .expect(404);
    const servant = await servantSession(app, 'uid-900', '900');
    await putRule(servant, {}, '900').expect(403); // a servant on his own rule
  });

  it('writes the change to access_log and notifies the owner', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await putRule(servant, {}).expect(200);
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
    await expect(
      stored((tx) => tx.accessLog.findFirstOrThrow({ where: { what: 'rule_change' } })),
    ).resolves.toMatchObject({
      profileId: mina,
      detail: today,
    });
    const inbox = await http(app)
      .get(`/v1/profiles/${mina}/inbox`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(inbox.body.items).toContainEqual(expect.objectContaining({ kind: 'rule_changed' }));
  });
});
