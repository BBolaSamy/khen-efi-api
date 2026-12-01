import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { TrafficCounter } from '../../src/modules/insights/application/traffic-counter';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { integrationPut, personBody } from './integration';

const AT = '2026-12-01T09:00:00Z';

interface Route {
  method: string;
  route: string;
  requests: number;
  client_errors: number;
  server_errors: number;
  avg_ms: number;
}

describe('S-104 API traffic: counts per day, no IP and no user', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let admin: string;
  let counter: TrafficCounter;
  const today = cairoToday();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    counter = app.get(TrafficCounter);
    await integrationPut(app, 'people/800', {
      ...personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      updated_at: AT,
    }).expect(200);
    await integrationPut(app, 'users/uid-800', {
      person_ref: '800',
      state: 'approved',
      admin: true,
      updated_at: AT,
    }).expect(200);
    const res = await http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: await signedIn(CHURCH_ADMIN_PROJECT, 'uid-800'), client_app: 'core-admin' })
      .expect(200);
    admin = `Bearer ${res.body.access_token as string}`;
    await counter.flush();
    await owner.requestCount.deleteMany();
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const traffic = (query = `?from=${today}&to=${today}`, bearer = admin) =>
    http(app).get(`/v1/admin/traffic${query}`).set('Authorization', bearer);
  const dayTotal = async () =>
    ((await traffic().expect(200)).body.days as { requests: number }[])[0]!.requests;

  it('counts every request by day, app, route template and status class', async () => {
    for (let i = 0; i < 3; i++) await http(app).get('/health').expect(200);
    await http(app).get('/v1/profiles').expect(401);
    await http(app).get('/v1/no-such-route').expect(404);
    const guardian = await signedInAccount(app, owner);
    const profile = randomUUID();
    await http(app)
      .get(`/v1/profiles/${profile}/days/${today}`)
      .set('Authorization', guardian.bearer)
      .expect(403);
    await traffic().expect(200);
    await counter.flush();

    const res = await traffic().expect(200);
    const routes = res.body.routes as Route[];
    const find = (method: string, route: string) =>
      routes.find((r) => r.method === method && r.route === route);
    expect(find('GET', '/health')).toMatchObject({ requests: 3, client_errors: 0 });
    expect(find('GET', '/v1/profiles')).toMatchObject({ requests: 1, client_errors: 1 });
    expect(find('GET', '(unknown)')).toMatchObject({ requests: 1, client_errors: 1 });
    expect(find('GET', '/v1/profiles/:profileId/days/:day')).toMatchObject({ requests: 1 });
    expect(find('GET', '/v1/admin/traffic')).toMatchObject({ requests: 1, client_errors: 0 });
    expect(res.body.days).toEqual([
      {
        day: today,
        requests: 7,
        client_errors: 3,
        server_errors: 0,
        avg_ms: expect.any(Number),
      },
    ]);
    expect(res.body.apps).toEqual(
      expect.arrayContaining([
        { client_app: 'none', requests: 5 },
        { client_app: 'makhdoum-app', requests: 1 },
        { client_app: 'core-admin', requests: 1 },
      ]),
    );
    // A path's ids never reach the table: only the route template does.
    expect(JSON.stringify(res.body)).not.toContain(profile);
  });

  it('adds each flush to what the day already holds', async () => {
    await counter.flush();
    const before = await dayTotal();
    await counter.flush(); // the read just made
    await http(app).get('/health').expect(200);
    await counter.flush();
    expect(await dayTotal()).toBe(before + 2);
  });

  it('keeps no IP, no user and no path: the table has counts only', async () => {
    const columns = await owner.$queryRaw<{ name: string }[]>`
      SELECT column_name AS name FROM information_schema.columns
       WHERE table_name = 'request_count' ORDER BY ordinal_position`;
    expect(columns.map((c) => c.name)).toEqual([
      'day',
      'client_app',
      'method',
      'route',
      'status_class',
      'requests',
      'total_ms',
    ]);
  });

  it('forgets days older than 400', async () => {
    const row = (day: string) => ({
      day: dayToDate(day),
      clientApp: 'none',
      method: 'GET',
      route: '/health',
      statusClass: 2,
      requests: 1,
      totalMs: 1,
    });
    await owner.requestCount.createMany({
      data: [row(addDays(today, -401)), row(addDays(today, -400))],
    });
    await counter.prune(new Date());
    const left = await owner.requestCount.findMany({
      where: { day: { lt: dayToDate(addDays(today, -399)) } },
    });
    expect(left.map((r) => r.day.toISOString().slice(0, 10))).toEqual([addDays(today, -400)]);
  });

  it('every day of the range, oldest first, and a bad range is refused', async () => {
    const res = await traffic(`?from=${addDays(today, -2)}&to=${today}`).expect(200);
    expect((res.body.days as { day: string }[]).map((d) => d.day)).toEqual([
      addDays(today, -2),
      addDays(today, -1),
      today,
    ]);
    await traffic(`?from=${today}&to=${addDays(today, -1)}`).expect(422);
  });

  it('only for an admin', async () => {
    const guardian = await signedInAccount(app, owner);
    await traffic('', guardian.bearer).expect(403);
    const notAdmin = await signedInAccount(app, owner, 'core-admin');
    await traffic('', notAdmin.bearer).expect(403);
  });
});
