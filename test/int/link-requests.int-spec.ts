import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };
const MARINA = { name: 'مارينا سامح نصيف', birth_date: '2016-07-01', phone: '01033334444' };

describe('S-033 link requests for the servant', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class4a: string;
  let class5b: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) => integrationPut(app, path, body).expect(200);
    await put('cohorts/svc-primary', { name: 'ابتدائي', kind: 'service', updated_at: AT });
    for (const [ref, year] of [
      ['class-4a', 4],
      ['class-5b', 5],
    ] as const) {
      await put(`cohorts/${ref}`, {
        name: ref,
        kind: 'class',
        parent_ref: 'svc-primary',
        study_year: year,
        updated_at: AT,
      });
    }
    await put('people/5512', personBody());
    await put(
      'people/6620',
      personBody({
        name: MARINA.name,
        gender: 'female',
        birth_date: MARINA.birth_date,
        family_ref: 'fam-2',
        phones: { self: [], father: [], mother: [MARINA.phone] },
      }),
    );
    for (const ref of ['900', '901', '902'])
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      );
    const assign = (ref: string, body: object) =>
      put(`assignments/${ref}`, { updated_at: AT, ...body });
    await assign('m-5512', { kind: 'membership', person_ref: '5512', cohort_ref: 'class-4a' });
    await assign('m-6620', { kind: 'membership', person_ref: '6620', cohort_ref: 'class-4a' });
    await assign('a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view', 'set_rule'],
    });
    await assign('a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-5b',
      permissions: ['view'],
    });
    await assign('a-902', { kind: 'priest', person_ref: '902' });
    const ids = await asSystem(owner, CHURCH_ID, (tx) => tx.cohort.findMany());
    class4a = ids.find((c) => c.externalRef === 'class-4a')!.id;
    class5b = ids.find((c) => c.externalRef === 'class-5b')!.id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const join = async (entry: object) => {
    const guardian = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...entry })
      .expect(200);
    return {
      ...guardian,
      ...(res.body as { outcome: string; profile_id: string; request_id: string }),
    };
  };
  const list = (bearer: string, cohortId = class4a) =>
    http(app).get(`/v1/cohorts/${cohortId}/link-requests`).set('Authorization', bearer);
  const decide = (bearer: string, id: string, action: 'approve' | 'reject', body: object = {}) =>
    http(app)
      .post(`/v1/link-requests/${id}/${action}`)
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), ...body });

  it("lists the cohort's provisional links and pending requests, typed next to held", async () => {
    const linked = await join(MINA);
    const pending = await join({ ...MARINA, phone: '01299999999' });
    expect([linked.outcome, pending.outcome]).toEqual(['linked', 'pending']);
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await list(servant).expect(200);
    expect(res.body.items).toEqual([
      expect.objectContaining({
        id: linked.request_id,
        state: 'provisional',
        tier: 'high',
        typed: { name: MINA.name, birth_date: MINA.birth_date },
        held: [
          {
            person_ref: '5512',
            name: 'مينا عادل فهيم',
            birth_date: '2015-03-14',
            phone_matches: 'father',
          },
        ],
      }),
      expect.objectContaining({
        id: pending.request_id,
        state: 'pending',
        tier: 'medium',
        held: [expect.objectContaining({ person_ref: '6620', phone_matches: null })],
      }),
    ]);
  });

  it('only a servant assigned to the cohort (or the priest) may review it: others get 403', async () => {
    const linked = await join(MINA);
    const other = await servantSession(app, 'uid-901', '901');
    expect((await list(other).expect(403)).body.error.code).toBe('forbidden');
    await decide(other, linked.request_id, 'approve').expect(403);
    await decide(other, linked.request_id, 'reject').expect(403);
    await list(other, class5b).expect(200);
    // A makhdoum-app session has no supervision scope.
    const guardian = await signedInAccount(app, owner);
    await list(guardian.bearer).expect(403);
    // The priest reviews every cohort.
    const priest = await servantSession(app, 'uid-902', '902');
    expect((await list(priest).expect(200)).body.items).toHaveLength(1);
    await list(priest, randomUUID()).expect(404);
  });

  it('held shows a class servant only the candidates he follows; the priest sees them all', async () => {
    // A boy of class 5B with the same birth date and a name close to Mina's (class 4A).
    await integrationPut(
      app,
      'people/7720',
      personBody({ name: 'مينا عادل منصور', family_ref: 'fam-3', phones: {} }),
    ).expect(200);
    await integrationPut(app, 'assignments/m-7720', {
      kind: 'membership',
      person_ref: '7720',
      cohort_ref: 'class-5b',
      updated_at: AT,
    }).expect(200);
    // Without a class link the whole church is searched: both match at medium.
    const pending = await join({ ...MINA, phone: '01299999999' });
    expect(pending.outcome).toBe('pending');
    const heldRefs = (body: { items: { id: string; held: { person_ref: string }[] }[] }) =>
      body.items.find((i) => i.id === pending.request_id)?.held.map((h) => h.person_ref);

    const class4aServant = await servantSession(app, 'uid-900', '900');
    const mine = (await list(class4aServant).expect(200)).body;
    expect(heldRefs(mine)).toEqual(['5512']);
    expect(JSON.stringify(mine)).not.toContain('مينا عادل منصور');
    const class5bServant = await servantSession(app, 'uid-901', '901');
    expect(heldRefs((await list(class5bServant, class5b).expect(200)).body)).toEqual(['7720']);
    const priest = await servantSession(app, 'uid-902', '902');
    expect(heldRefs((await list(priest).expect(200)).body)).toEqual(['5512', '7720']);

    // The other class's child stays out of reach, and out of the decision's answer too.
    await decide(class4aServant, pending.request_id, 'approve', { person_ref: '7720' }).expect(403);
    // One person shown, two proposed: approving still names him.
    const unnamed = await decide(class4aServant, pending.request_id, 'approve').expect(422);
    expect(unnamed.body.error.details.fields).toEqual([
      expect.objectContaining({ field: 'person_ref' }),
    ]);
    const rejected = await decide(class4aServant, pending.request_id, 'reject').expect(200);
    expect(rejected.body.held.map((h: { person_ref: string }) => h.person_ref)).toEqual(['5512']);
  });

  it('approve confirms a provisional link; approve-all confirms every high-tier one', async () => {
    const first = await join(MINA);
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await decide(servant, first.request_id, 'approve').expect(200);
    expect(res.body.state).toBe('approved');
    await decide(servant, first.request_id, 'approve').expect(200); // again: no change

    const second = await join(MARINA);
    expect(second.outcome).toBe('linked');
    // A medium one is not confirmed by approve-all.
    await join({ ...MINA, phone: '01299999999' });
    const all = await http(app)
      .post(`/v1/cohorts/${class4a}/link-requests/approve-all`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    expect(all.body).toEqual({ approved: 1 });
    await expect(
      stored((tx) => tx.linkRequest.count({ where: { state: 'approved' } })),
    ).resolves.toBe(2);
  });

  it('approving a pending request links the guardian and emits profile.linked', async () => {
    const pending = await join({ ...MINA, phone: '01299999999' });
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await decide(servant, pending.request_id, 'approve').expect(200);
    expect(res.body.state).toBe('approved');
    const profiles = await http(app)
      .get('/v1/profiles')
      .set('Authorization', pending.bearer)
      .expect(200);
    expect(profiles.body.items).toEqual([expect.objectContaining({ role: 'guardian' })]);
    await expect(owner.outbox.count({ where: { type: 'profile.linked' } })).resolves.toBe(1);
  });

  it('rejecting a provisional link removes it and deletes the marks made during it', async () => {
    const linked = await join(MINA);
    const today = cairoToday();
    await http(app)
      .post(`/v1/profiles/${linked.profile_id}/days/${today}/marks`)
      .set('Authorization', linked.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(200);
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await decide(servant, linked.request_id, 'reject').expect(200);
    expect(res.body.state).toBe('rejected');
    for (let i = 0; i < 3; i++) await app.get(OutboxWorker).drain(100);

    const profiles = await http(app)
      .get('/v1/profiles')
      .set('Authorization', linked.bearer)
      .expect(200);
    expect(profiles.body.items).toEqual([]);
    const where = { profileId: linked.profile_id };
    await expect(stored((tx) => tx.dayLog.count({ where }))).resolves.toBe(0);
    await expect(stored((tx) => tx.markEvent.count({ where }))).resolves.toBe(0);
    await expect(stored((tx) => tx.progress.findUnique({ where }))).resolves.toMatchObject({
      currentStreak: 0,
    });
    // Rejected stays rejected: approving it now is a conflict.
    await decide(servant, linked.request_id, 'approve').expect(409);
  });
});
