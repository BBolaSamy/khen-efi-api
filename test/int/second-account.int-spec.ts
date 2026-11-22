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

describe('S-037 a second account on the same profile', () => {
  let app: INestApplication;
  let owner: PrismaClient;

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
    await put('cohorts/class-4a', {
      name: 'class-4a',
      kind: 'class',
      study_year: 4,
      updated_at: AT,
    });
    await put('people/5512', personBody());
    await put('people/900', personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }));
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
      updated_at: AT,
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view'],
      updated_at: AT,
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const join = async () => {
    const guardian = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...MINA })
      .expect(200);
    return {
      ...guardian,
      ...(res.body as { outcome: string; profile_id: string; request_id: string }),
    };
  };
  const approve = (servant: string, id: string) =>
    http(app)
      .post(`/v1/link-requests/${id}/approve`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
  const deliverAll = async () => {
    for (let i = 0; i < 5; i++) await app.get(OutboxWorker).drain(200);
  };

  /** Guardian A, linked and approved, with a mark today. */
  async function firstGuardian(servant: string) {
    const a = await join();
    await approve(servant, a.request_id);
    await http(app)
      .post(`/v1/profiles/${a.profile_id}/days/${cairoToday()}/marks`)
      .set('Authorization', a.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(200);
    return a;
  }

  it('a join on a profile with a link and data never links at once: it waits for the servant', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const a = await firstGuardian(servant);
    const b = await join();
    expect(b).toMatchObject({ outcome: 'pending', profile_id: null });
    const profiles = await http(app).get('/v1/profiles').set('Authorization', b.bearer).expect(200);
    expect(profiles.body.items).toEqual([]);
    const list = await http(app)
      .get(`/v1/cohorts/${(await stored((tx) => tx.cohort.findFirstOrThrow())).id}/link-requests`)
      .set('Authorization', servant)
      .expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({
        id: b.request_id,
        state: 'pending',
        held: [expect.objectContaining({ person_ref: '5512' })],
      }),
    ]);
    expect(a.outcome).toBe('linked');
  });

  it('after approval both accounts open the same profile and see the same data; the profile is notified', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const a = await firstGuardian(servant);
    await deliverAll();
    const before = await stored((tx) => tx.inboxItem.count({ where: { kind: 'link' } }));

    const b = await join();
    await approve(servant, b.request_id);
    const day = (bearer: string) =>
      http(app)
        .get(`/v1/profiles/${a.profile_id}/days/${cairoToday()}`)
        .set('Authorization', bearer)
        .expect(200);
    const [dayA, dayB] = [(await day(a.bearer)).body, (await day(b.bearer)).body];
    expect(dayB).toEqual(dayA);
    expect(dayB.items).toContainEqual(expect.objectContaining({ key: 'bible', value: 1 }));

    // The link notification is written to the profile's inbox, which every account of it
    // reads, and pushed to the devices of every account: the existing guardian included.
    await deliverAll();
    await expect(stored((tx) => tx.inboxItem.count({ where: { kind: 'link' } }))).resolves.toBe(
      before + 1,
    );
    const inboxA = await http(app)
      .get(`/v1/profiles/${a.profile_id}/inbox`)
      .set('Authorization', a.bearer)
      .expect(200);
    expect(inboxA.body.items.filter((i: { kind: string }) => i.kind === 'link')).toHaveLength(
      before + 1,
    );
  });

  it('a guardian removes his own link, never another account’s, and never the last one', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const a = await firstGuardian(servant);
    const b = await join();
    await approve(servant, b.request_id);
    const remove = (bearer: string, accountId: string) =>
      http(app)
        .delete(`/v1/profiles/${a.profile_id}/links/${accountId}`)
        .set('Authorization', bearer);

    await remove(a.bearer, b.accountId).expect(403);
    await remove(b.bearer, b.accountId).expect(204);
    const pickerB = await http(app).get('/v1/profiles').set('Authorization', b.bearer).expect(200);
    expect(pickerB.body.items).toEqual([]);
    const last = await remove(a.bearer, a.accountId).expect(409);
    expect(last.body.error.code).toBe('conflict');
    // B no longer opens the profile at all.
    await remove(b.bearer, b.accountId).expect(403);
  });
});
