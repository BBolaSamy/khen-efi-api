import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { ProgramsService } from '../../src/modules/programs';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-071 feature guard', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let guardian: { bearer: string };
  let mina: string;
  let service: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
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
    service = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'svc-primary' } }),
      )
    ).id;
  });

  afterAll(async () => {
    await owner.feature.update({ where: { key: 'competitions' }, data: { minAppVersion: null } });
    await app.close();
    await owner.$disconnect();
  });

  const setting = (scope: string, scopeRef: string, key: string, enabled: boolean) =>
    asSystem(owner, CHURCH_ID, (tx: Prisma.TransactionClient) =>
      tx.featureSetting.create({
        data: { tenantId: CHURCH_ID, scope, scopeRef, featureKey: key, enabled },
      }),
    );
  const profiles = (version?: string) => {
    const req = http(app).get('/v1/profiles').set('Authorization', guardian.bearer);
    return (version ? req.set('X-App-Version', version) : req).expect(200);
  };

  it('a route of a feature that is off answers 403 feature_disabled; others still work', async () => {
    await http(app)
      .get(`/v1/profiles/${mina}/days/${today}`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    await setting('service', service, 'notebook', false);
    for (const path of [`days/${today}`, 'progress', 'medals', 'rule']) {
      const res = await http(app)
        .get(`/v1/profiles/${mina}/${path}`)
        .set('Authorization', guardian.bearer);
      expect({ path, status: res.status, code: res.body.error?.code }).toEqual({
        path,
        status: 403,
        code: 'feature_disabled',
      });
    }
    await http(app)
      .get(`/v1/profiles/${mina}/inbox`)
      .set('Authorization', guardian.bearer)
      .expect(200);
  });

  it('GET /v1/profiles returns the real features, filtered by the app version', async () => {
    expect((await profiles()).body.items[0].features).toEqual([
      'leaderboard',
      'library',
      'notebook',
    ]);
    await setting('church', '', 'competitions', true);
    await owner.feature.update({
      where: { key: 'competitions' },
      data: { minAppVersion: '2.0.0' },
    });
    expect((await profiles('1.9.3')).body.items[0].features).toEqual([
      'leaderboard',
      'library',
      'notebook',
    ]);
    expect((await profiles('2.0.0')).body.items[0].features).toEqual([
      'competitions',
      'leaderboard',
      'library',
      'notebook',
    ]);
    expect((await profiles()).body.items[0].features).toEqual([
      'competitions',
      'leaderboard',
      'library',
      'notebook',
    ]);
    await setting('service', service, 'notebook', false);
    expect((await profiles('2.0.0')).body.items[0].features).toEqual([
      'competitions',
      'leaderboard',
      'library',
    ]);
  });

  it('a feature that is off sends no notifications', async () => {
    await setting('service', service, 'notebook', false);
    await app
      .get(UnitOfWork)
      .run({ tenantId: CHURCH_ID, profileId: mina }, () =>
        app
          .get(ProgramsService)
          .requestNotification({ profileId: mina, kind: 'medal', template: 'medal' }),
      );
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
    const kinds = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.inboxItem.findMany({ where: { profileId: mina } }),
      )
    ).map((i) => i.kind);
    expect(kinds).toEqual(['link']); // the link notice belongs to no feature
  });

  it('a servant does not see a notebook that is off for that person', async () => {
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    await integrationPut(app, 'people/900', {
      ...personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      updated_at: AT,
    }).expect(200);
    await integrationPut(app, 'assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view'],
      updated_at: AT,
    }).expect(200);
    const servant = await servantSession(app, 'uid-900', '900');
    await http(app).get('/v1/people/5512/summary').set('Authorization', servant).expect(200);
    await setting('service', service, 'notebook', false);
    const res = await http(app)
      .get('/v1/people/5512/summary')
      .set('Authorization', servant)
      .expect(403);
    expect(res.body.error.code).toBe('feature_disabled');
  });
});
