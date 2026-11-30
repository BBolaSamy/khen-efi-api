import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-072 admin endpoints and change log', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let service: string;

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
    await put('cohorts/svc-primary', { name: 'ابتدائي', kind: 'service' });
    await put('cohorts/class-4a', {
      name: 'رابعة',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 4,
    });
    await put('people/5512', personBody());
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    for (const ref of ['800', '900']) {
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      );
    }
    await put('users/uid-800', { person_ref: '800', state: 'approved', admin: true });
    service = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'svc-primary' } }),
      )
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  /** The dashboard: Church Admin's user, signed in to the core-admin client app. */
  const dashboard = async (uid: string) => {
    const res = await http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: await signedIn(CHURCH_ADMIN_PROJECT, uid), client_app: 'core-admin' })
      .expect(200);
    return `Bearer ${res.body.access_token as string}`;
  };
  const setService = (bearer: string, key: string, enabled: boolean, opId = randomUUID()) =>
    http(app)
      .put(`/v1/admin/cohorts/${service}/features/${key}`)
      .set('Authorization', bearer)
      .send({ op_id: opId, enabled });

  it('returns services against features with their effective state', async () => {
    const admin = await dashboard('uid-800');
    const res = await http(app).get('/v1/admin/features').set('Authorization', admin).expect(200);
    expect(res.body.features.map((f: { key: string }) => f.key)).toEqual([
      'competitions',
      'leaderboard',
      'library',
      'notebook',
    ]);
    const rows = res.body.rows as {
      scope: string;
      ref: string;
      features: Record<string, { enabled: boolean; source: string }>;
    }[];
    expect(rows[0]).toMatchObject({
      scope: 'church',
      features: { notebook: { enabled: true, source: 'church' } },
    });
    expect(
      rows.find((r) => r.scope === 'stage' && r.ref === 'servant')?.features.competitions,
    ).toEqual({ enabled: false, source: 'stage' });
    expect(rows.find((r) => r.scope === 'service')).toMatchObject({
      ref: service,
      name: 'ابتدائي',
    });
  });

  it('switches a service, logs who and what, emits feature.changed; the same op_id once', async () => {
    const admin = await dashboard('uid-800');
    const opId = randomUUID();
    const res = await setService(admin, 'competitions', true, opId).expect(200);
    expect(res.body).toEqual({
      scope: 'service',
      ref: service,
      feature_key: 'competitions',
      enabled: true,
    });
    await setService(admin, 'competitions', true, opId).expect(200);
    const log = await stored((tx) => tx.featureChangeLog.findMany());
    expect(log).toEqual([
      expect.objectContaining({
        scope: 'service',
        scopeRef: service,
        featureKey: 'competitions',
        fromEnabled: null,
        toEnabled: true,
      }),
    ]);
    await expect(owner.outbox.count({ where: { type: 'feature.changed' } })).resolves.toBe(1);
    const table = await http(app).get('/v1/admin/features').set('Authorization', admin).expect(200);
    const row = (table.body.rows as { ref: string; features: Record<string, unknown> }[]).find(
      (r) => r.ref === service,
    );
    expect(row?.features.competitions).toEqual({ enabled: true, source: 'service' });
    await http(app)
      .put('/v1/admin/stages/prep/features/competitions')
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), enabled: true })
      .expect(200);
    await http(app)
      .put('/v1/admin/church/features/competitions')
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), enabled: false })
      .expect(200);
    await http(app)
      .put('/v1/admin/stages/nowhere/features/competitions')
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), enabled: true })
      .expect(404);
    await setService(admin, 'no-such-feature', true).expect(404);
  });

  it('needs the admin scope and the admin permission', async () => {
    const churchAdmin = await servantSession(app, 'uid-801', '900'); // a Church Admin session
    await http(app).get('/v1/admin/features').set('Authorization', churchAdmin).expect(403);
    await integrationPut(app, 'users/uid-900', {
      person_ref: '900',
      state: 'approved',
      updated_at: AT,
    }).expect(200);
    const notAdmin = await dashboard('uid-900');
    const res = await http(app)
      .get('/v1/admin/features')
      .set('Authorization', notAdmin)
      .expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('turning a feature off deletes no data: it returns when turned on', async () => {
    const guardian = await signedInAccount(app, owner);
    const mina = (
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
    ).body.profile_id as string;
    await http(app)
      .post(`/v1/profiles/${mina}/days/${today}/marks`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 2 })
      .expect(200);
    const admin = await dashboard('uid-800');
    await setService(admin, 'notebook', false).expect(200);
    await http(app)
      .get(`/v1/profiles/${mina}/days/${today}`)
      .set('Authorization', guardian.bearer)
      .expect(403);
    await setService(admin, 'notebook', true).expect(200);
    const day = await http(app)
      .get(`/v1/profiles/${mina}/days/${today}`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(day.body.items).toContainEqual(expect.objectContaining({ key: 'bible', value: 2 }));
  });
});
