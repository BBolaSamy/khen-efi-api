import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { systemAdminSession } from './system-admin';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
type Person = { bearer: string; profileId: string };
type Cell = { enabled: boolean; source: string };
type Row = { scope: string; ref: string; name: string; features: Record<string, Cell> };

/**
 * QA scenario C-6: the dashboard (core-admin), as the church's system admin uses it over a
 * few days: the features table, switches per church, stage and service and what each app
 * then shows, the general settings, and the integrity report of the restore drill, with a
 * second church on the same server.
 * Docs: design section 10, docs/api/README.md (the dashboard), assumptions 132-139, 148.
 */
describe('QA C-6 the dashboard: features, settings, integrity', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let prepService: string;
  let primaryService: string;
  let class8: string;
  let admin: string;
  let servant: string;
  let mina: Person;
  let youssef: Person;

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
    await put('cohorts/svc-prep', { name: 'خدمة إعدادي', kind: 'service' });
    await put('cohorts/svc-primary', { name: 'خدمة ابتدائي', kind: 'service' });
    await put('cohorts/class-8', {
      name: 'تانية إعدادي',
      kind: 'class',
      parent_ref: 'svc-prep',
      study_year: 8,
    });
    await put('cohorts/class-4', {
      name: 'رابعة ابتدائي',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 4,
    });
    await put('people/5512', personBody({ study_year: 8 }));
    await put(
      'people/5514',
      personBody({
        name: 'يوسف ماجد رزق',
        birth_date: '2016-02-02',
        study_year: 4,
        family_ref: 'fam-5',
        phones: { father: ['01222222222'] },
      }),
    );
    for (const [ref, name] of [
      ['800', 'سامي كمال عوض'],
      ['900', 'بيشوي سمير حنا'],
    ]) {
      await put(
        `people/${ref}`,
        personBody({ name, study_year: null, family_ref: null, phones: {} }),
      );
    }
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-8',
    });
    await put('assignments/m-5514', {
      kind: 'membership',
      person_ref: '5514',
      cohort_ref: 'class-4',
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      permissions: ['view', 'set_rule'],
    });
    await put('users/uid-800', { person_ref: '800', state: 'approved', admin: true });
    prepService = await cohortId('svc-prep');
    primaryService = await cohortId('svc-primary');
    class8 = await cohortId('class-8');
    admin = await dashboard();
    servant = await servantSession(app, 'uid-900', '900');
    mina = await join({ name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' });
    youssef = await join({
      name: 'يوسف ماجد رزق',
      birth_date: '2016-02-02',
      phone: '01222222222',
    });
    await deliverAll();
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  async function cohortId(ref: string) {
    return (await stored((tx) => tx.cohort.findFirstOrThrow({ where: { externalRef: ref } }))).id;
  }
  async function deliverAll() {
    for (let i = 0; i < 5; i++) await app.get(OutboxWorker).drain(500);
  }
  /** The dashboard: a system admin with his own password (S-106), not a Church Admin user. */
  async function dashboard() {
    return (await systemAdminSession(app)).bearer;
  }
  async function join(entry: object): Promise<Person> {
    const guardian = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...entry })
      .expect(200);
    expect(res.body.outcome).toBe('linked');
    return { bearer: guardian.bearer, profileId: res.body.profile_id as string };
  }
  const get = (bearer: string, path: string) => http(app).get(path).set('Authorization', bearer);
  const switchTo = (path: string, enabled: boolean, opId = randomUUID()) =>
    http(app).put(`/v1/admin/${path}`).set('Authorization', admin).send({ op_id: opId, enabled });
  const featuresOf = async (p: Person) =>
    (
      (await get(p.bearer, '/v1/profiles').expect(200)).body.items as {
        id: string;
        features: string[];
      }[]
    )
      .find((i) => i.id === p.profileId)!
      .features.slice()
      .sort();
  const table = async () => {
    const res = await get(admin, '/v1/admin/features').expect(200);
    return res.body as { features: { key: string }[]; rows: Row[] };
  };
  const row = (rows: Row[], scope: string, ref: string) =>
    rows.find((r) => r.scope === scope && r.ref === ref)!;

  it('a service, a stage and the church switched in turn: the table and the apps follow', async () => {
    const t = await table();
    expect(t.rows[0]).toMatchObject({ scope: 'church', ref: '' });
    expect(
      t.rows
        .filter((r) => r.scope === 'stage')
        .map((r) => r.ref)
        .sort(),
    ).toEqual(['prep', 'primary', 'secondary', 'servant', 'university']);
    expect(
      t.rows
        .filter((r) => r.scope === 'service')
        .map((r) => r.ref)
        .sort(),
    ).toEqual([prepService, primaryService].sort());
    expect(row(t.rows, 'service', prepService)).toMatchObject({
      name: 'خدمة إعدادي',
      features: { notebook: { enabled: true, source: 'church' } },
    });
    expect(await featuresOf(mina)).toEqual(['leaderboard', 'library', 'notebook']);

    // Day 1: Mina marks; then the prep service's notebook is switched off.
    await http(app)
      .post(`/v1/profiles/${mina.profileId}/days/${today}/marks`)
      .set('Authorization', mina.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);
    const off = await switchTo(`cohorts/${prepService}/features/notebook`, false).expect(200);
    expect(off.body).toEqual({
      scope: 'service',
      ref: prepService,
      feature_key: 'notebook',
      enabled: false,
    });
    expect(await featuresOf(mina)).toEqual(['leaderboard', 'library']);
    expect(await featuresOf(youssef)).toEqual(['leaderboard', 'library', 'notebook']);
    const day = await get(mina.bearer, `/v1/profiles/${mina.profileId}/days/${today}`).expect(403);
    expect(day.body.error.code).toBe('feature_disabled');
    // His servant: still in the class list (assumption 136), his notebook closed.
    const list = await get(servant, `/v1/cohorts/${class8}/summary`).expect(200);
    expect(list.body.items.map((i: { person_ref: string }) => i.person_ref)).toEqual(['5512']);
    const person = await get(servant, '/v1/people/5512/summary').expect(403);
    expect(person.body.error.code).toBe('feature_disabled');
    expect(row((await table()).rows, 'service', prepService).features.notebook).toEqual({
      enabled: false,
      source: 'service',
    });

    // Day 2: on again. Nothing was deleted (design section 10).
    await switchTo(`cohorts/${prepService}/features/notebook`, true).expect(200);
    const back = await get(mina.bearer, `/v1/profiles/${mina.profileId}/days/${today}`).expect(200);
    expect(back.body.items).toContainEqual(
      expect.objectContaining({ key: 'prayer_prime', value: 1 }),
    );
    await get(servant, '/v1/people/5512/summary').expect(200);

    // Day 3: the prep stage loses the library; the primary child keeps it. Then the prep
    // service turns it back on for itself: the service beats the stage.
    await switchTo('stages/prep/features/library', false).expect(200);
    await get(mina.bearer, `/v1/profiles/${mina.profileId}/library`).expect(403);
    await get(youssef.bearer, `/v1/profiles/${youssef.profileId}/library`).expect(200);
    expect(row((await table()).rows, 'stage', 'prep').features.library).toEqual({
      enabled: false,
      source: 'stage',
    });
    await switchTo(`cohorts/${prepService}/features/library`, true).expect(200);
    await get(mina.bearer, `/v1/profiles/${mina.profileId}/library`).expect(200);

    // Day 4: the whole church loses the board (the same op_id twice is one change).
    const once = randomUUID();
    await switchTo('church/features/leaderboard', false, once).expect(200);
    await switchTo('church/features/leaderboard', false, once).expect(200);
    await get(youssef.bearer, `/v1/profiles/${youssef.profileId}/leaderboard`).expect(403);
    expect(row((await table()).rows, 'church', '').features.leaderboard).toEqual({
      enabled: false,
      source: 'church',
    });

    // Every change once in the log, with from what to what.
    const log = await stored((tx) => tx.featureChangeLog.findMany({ orderBy: { id: 'asc' } }));
    expect(log.map((l) => [l.scope, l.featureKey, l.fromEnabled, l.toEnabled])).toEqual([
      ['service', 'notebook', null, false],
      ['service', 'notebook', false, true],
      ['stage', 'library', null, false],
      ['service', 'library', null, true],
      ['church', 'leaderboard', null, false],
    ]);
  });

  it('refuses what is not a feature, a stage or a service, and anyone without the admin permission', async () => {
    await switchTo('church/features/fasting', false).expect(404);
    await switchTo('stages/kindergarten/features/library', false).expect(404);
    // A class is not a service.
    await switchTo(`cohorts/${class8}/features/library`, false).expect(404);
    await switchTo('cohorts/not-an-id/features/library', false).expect(404);
    // An account of the dashboard's app that is no system admin: 403.
    const plain = (await signedInAccount(app, owner, 'core-admin')).bearer;
    await get(plain, '/v1/admin/features').expect(403);
    // A Church Admin session has no admin scope, nor a makhdoum's: 403.
    await get(servant, '/v1/admin/features').expect(403);
    await get(mina.bearer, '/v1/admin/features').expect(403);
    await expect(stored((tx) => tx.featureChangeLog.count())).resolves.toBe(0);
  });

  it('the minimum year for an own account: read, set, refused when wrong, and the join follows it', async () => {
    const setting = '/v1/admin/settings/min_independent_study_year';
    expect((await get(admin, setting).expect(200)).body).toEqual({
      key: 'min_independent_study_year',
      value: 6,
    });
    const set = (value: unknown) =>
      http(app).put(setting).set('Authorization', admin).send({ op_id: randomUUID(), value });
    expect((await set(9).expect(200)).body).toEqual({
      key: 'min_independent_study_year',
      value: 9,
    });
    await set(0).expect(422);
    await set('7').expect(422);
    await get(admin, '/v1/admin/settings/max_children').expect(404);
    await get(servant, setting).expect(403);

    // A boy of second prep (year 8) with his own phone cannot link his own account now.
    await integrationPut(
      app,
      'people/5520',
      personBody({
        name: 'كيرلس ماجد سمير',
        birth_date: '2013-07-07',
        study_year: 8,
        family_ref: 'fam-7',
        phones: { self: ['01033333333'] },
        updated_at: AT,
      }),
    ).expect(200);
    const himself = await signedInAccount(app, owner);
    const asSelf = () =>
      http(app).post('/v1/profiles/join').set('Authorization', himself.bearer).send({
        op_id: randomUUID(),
        name: 'كيرلس ماجد سمير',
        birth_date: '2013-07-07',
        phone: '01033333333',
        role: 'self',
      });
    const refused = await asSelf().expect(422);
    expect(refused.body.error.details.fields[0].field).toBe('role');
    await set(8).expect(200);
    const allowed = await asSelf().expect(200);
    expect(allowed.body.outcome).toBe('linked');
  });

  it('the integrity report counts this church only, with its own latest marked day', async () => {
    // Mina marks yesterday (late, still open); a child of another church marks today.
    await http(app)
      .post(`/v1/profiles/${mina.profileId}/days/${addDays(today, -1)}/marks`)
      .set('Authorization', mina.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);
    const other = await signedInAccount(app, owner);
    const devProfile = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', other.bearer)
      .send({
        op_id: devProfile,
        display_name: 'يوحنا شنودة',
        stage: 'primary',
        role: 'guardian',
      })
      .expect(201);
    await http(app)
      .post(`/v1/profiles/${devProfile}/days/${today}/marks`)
      .set('Authorization', other.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);

    // Two churches now: the system admin names his (S-106).
    const res = await get(admin, `/v1/admin/integrity?church=${CHURCH_ID}`).expect(200);
    expect(res.body).toMatchObject({
      latest_day: addDays(today, -1),
      migration: expect.stringMatching(/^\d{14}_/),
    });
    const tables = new Map(
      (res.body.tables as { table: string; rows: number }[]).map((t) => [t.table, t.rows]),
    );
    const truth = await stored(async (tx) => ({
      profile: await tx.profile.count({ where: { tenantId: CHURCH_ID } }),
      day_log: await tx.dayLog.count({ where: { tenantId: CHURCH_ID } }),
      cohort: await tx.cohort.count({ where: { tenantId: CHURCH_ID } }),
      supervision: await tx.supervision.count({ where: { tenantId: CHURCH_ID } }),
    }));
    for (const [table, rows] of Object.entries(truth)) {
      expect({ table, rows: tables.get(table) }).toEqual({ table, rows });
    }
    // The other church exists, and its child is not counted here.
    await expect(
      asSystem(owner, DEV_TENANT_ID, (tx) =>
        tx.profile.count({ where: { tenantId: DEV_TENANT_ID } }),
      ),
    ).resolves.toBe(1);
    await get(servant, '/v1/admin/integrity').expect(403);
  });
});
