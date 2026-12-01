import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { listRoutes } from '../../src/platform/openapi/routes';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-076 rate limits and a security pass', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let mina: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(200);
    await put('cohorts/class-4a', { name: 'رابعة', kind: 'class', study_year: 4 });
    await put('people/5512', personBody());
    await put(
      'people/900',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
    );
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    const guardian = await signedInAccount(app, owner);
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

  beforeEach(() => app.get(RateLimiter).reset());

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const fill = (path: string, params: Record<string, string>) =>
    path.replace(/:([A-Za-z]+)/g, (_, name: string) => params[name] ?? randomUUID());
  /** A valid body where the route needs one, so the answer is about permission, not shape. */
  const bodyFor = (path: string): object => {
    if (path.endsWith('/rule')) {
      return {
        op_id: randomUUID(),
        effective_date: cairoToday(),
        weekdays: Array.from({ length: 7 }, (_, weekday) => ({ weekday, items: [] })),
      };
    }
    if (path.endsWith('/level')) return { op_id: randomUUID(), level: 1, part: 1 };
    return { op_id: randomUUID() };
  };
  const call = (method: string, path: string, bearer: string) => {
    const req = http(app)
      [method.toLowerCase() as 'get' | 'post' | 'put' | 'delete'](path)
      .set('Authorization', bearer);
    return method === 'GET' ? req : req.send(bodyFor(path));
  };

  it('every /v1/profiles/{id} route answers 403 to an account the profile is not linked to', async () => {
    const stranger = await signedInAccount(app, owner);
    const routes = listRoutes(app).filter((r) => r.path.includes('/:profileId'));
    expect(routes.length).toBeGreaterThan(15);
    const results = [];
    for (const r of routes) {
      const res = await call(
        r.method,
        fill(r.path, { profileId: mina, day: cairoToday() }),
        stranger.bearer,
      );
      results.push(`${r.method} ${r.path} ${res.status}`);
    }
    expect(results.filter((line) => !line.endsWith(' 403'))).toEqual([]);
  });

  it('every /v1/people/{ref} route answers 403 to a servant without an assignment on that person', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const routes = listRoutes(app).filter((r) => r.path.includes('/:personRef'));
    expect(routes.length).toBeGreaterThanOrEqual(5);
    const results = [];
    for (const r of routes) {
      const res = await call(
        r.method,
        fill(r.path, { personRef: '5512', day: cairoToday() }),
        servant,
      );
      results.push(`${r.method} ${r.path} ${res.status}`);
    }
    expect(results.filter((line) => !line.endsWith(' 403'))).toEqual([]);
  });

  it('every route reading another person is marked, and only follower and admin routes are', () => {
    const marked = listRoutes(app)
      .filter((r) => r.readsOthersData)
      .map((r) => `${r.method} ${r.path}`);
    expect(marked).toEqual([
      // The dashboard's users list (S-102): each person shown is written to access_log.
      'GET /v1/admin/people',
      'GET /v1/cohorts/:cohortId/edit-requests',
      'GET /v1/cohorts/:cohortId/link-requests',
      'GET /v1/cohorts/:cohortId/summary',
      'GET /v1/leaderboard',
      'GET /v1/people/:personRef/days',
      'GET /v1/people/:personRef/days/:day',
      'GET /v1/people/:personRef/medals',
      'GET /v1/people/:personRef/rule',
      'GET /v1/people/:personRef/summary',
    ]);
  });

  it('refresh is rate limited per address', async () => {
    let last = 0;
    for (let i = 0; i < 61; i++) {
      last = (
        await http(app)
          .post('/v1/auth/refresh')
          .send({ refresh_token: 'x'.repeat(40) })
      ).status;
    }
    expect(last).toBe(429);
  });
});
