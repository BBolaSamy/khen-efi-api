import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { appClient, asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-058 access log and who follows me', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let guardian: { bearer: string };
  let mina: string;
  let class4a: string;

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
    await put('cohorts/class-5b', {
      name: 'خامسة',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 5,
    });
    await put('people/5512', personBody());
    const names: Record<string, string> = {
      '900': 'بيشوي سمير حنا',
      '901': 'مارك فايز داود',
      '902': 'القس يوحنا فايز',
      '903': 'جورج نبيل عزيز',
    };
    for (const [ref, name] of Object.entries(names)) {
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
      cohort_ref: 'svc-primary',
      permissions: ['follow_servants'],
    });
    await put('assignments/a-902', { kind: 'priest', person_ref: '902' });
    await put('assignments/a-903', {
      kind: 'servant',
      person_ref: '903',
      cohort_ref: 'class-5b',
      permissions: ['view'],
    });
    class4a = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-4a' } }),
      )
    ).id;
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

  const logs = () =>
    asSystem(owner, CHURCH_ID, (tx) => tx.accessLog.findMany({ orderBy: { id: 'asc' } }));
  const followers = (bearer: string, profileId: string) =>
    http(app).get(`/v1/profiles/${profileId}/followers`).set('Authorization', bearer).expect(200);

  it('every successful read of another person writes access_log; a refused one writes nothing', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await http(app).get('/v1/people/5512/summary').set('Authorization', servant).expect(200);
    await http(app).get(`/v1/people/5512/days/${today}`).set('Authorization', servant).expect(200);
    await http(app).get(`/v1/cohorts/${class4a}/summary`).set('Authorization', servant).expect(200);
    const outsider = await servantSession(app, 'uid-903', '903');
    await http(app).get('/v1/people/5512/summary').set('Authorization', outsider).expect(403);

    const rows = await logs();
    const reader = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '900' } }),
      )
    ).id;
    expect(rows.map((r) => [r.profileId, r.readerProfileId, r.what, r.detail])).toEqual([
      [mina, reader, 'summary', null],
      [mina, reader, 'day', today],
      [mina, reader, 'cohort_summary', class4a],
    ]);
  });

  it('the owner sees who follows him, with the permission and the last look', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await http(app).get('/v1/people/5512/summary').set('Authorization', servant).expect(200);
    const res = await followers(guardian.bearer, mina);
    expect(res.body.items).toEqual([
      {
        name: 'القس يوحنا فايز',
        role: 'priest',
        permissions: ['set_rule', 'view'],
        last_viewed_at: null,
      },
      {
        name: 'بيشوي سمير حنا',
        role: 'servant',
        permissions: ['set_rule', 'view'],
        last_viewed_at: expect.any(String),
      },
    ]);
  });

  it('a servant sees the priest and his service leader among who follows him', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const own = (await http(app).get('/v1/profiles').set('Authorization', servant).expect(200)).body
      .items[0].id;
    const res = await followers(servant, own);
    expect(res.body.items).toEqual([
      {
        name: 'القس يوحنا فايز',
        role: 'priest',
        permissions: ['set_rule', 'view'],
        last_viewed_at: null,
      },
      {
        name: 'مارك فايز داود',
        role: 'service_leader',
        permissions: ['view'],
        last_viewed_at: null,
      },
    ]);
  });

  it('access_log cannot be changed or deleted, and no route touches it', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await http(app).get('/v1/people/5512/summary').set('Authorization', servant).expect(200);
    const asApp = appClient();
    try {
      const inSystem = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
        asSystem(asApp, CHURCH_ID, fn);
      await expect(
        inSystem((tx) => tx.accessLog.updateMany({ data: { what: 'changed' } })),
      ).rejects.toThrow(/append-only/);
      await expect(inSystem((tx) => tx.accessLog.deleteMany())).rejects.toThrow(/append-only/);
    } finally {
      await asApp.$disconnect();
    }
    expect(await logs()).toHaveLength(1);
    const spec = readFileSync('openapi.json', 'utf8');
    expect(spec).not.toMatch(/access[-_]log/);
  });
});
