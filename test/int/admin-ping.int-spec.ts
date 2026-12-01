import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { FakeChurchAdmin } from './fake-church-admin';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { integrationPut, personBody } from './integration';

const SECRET = 'admin-ping-int-secret-0123456789abcdef';
const AT = '2026-12-01T09:00:00Z';

describe('S-100 the dashboard pings Church Admin with an admin session', () => {
  const church = new FakeChurchAdmin();
  let app: INestApplication;
  let owner: PrismaClient;
  let admin: string;

  beforeAll(async () => {
    await church.start();
    process.env.CHURCH_ADMIN_EVENTS_URL = church.url;
    process.env.CHURCH_ADMIN_EVENTS_SECRET = SECRET;
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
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
  });

  beforeEach(() => {
    church.received.length = 0;
    church.statuses = [];
  });

  afterAll(async () => {
    delete process.env.CHURCH_ADMIN_EVENTS_URL;
    delete process.env.CHURCH_ADMIN_EVENTS_SECRET;
    await app.close();
    await owner.$disconnect();
    await church.stop();
  });

  const ping = (bearer?: string) => {
    const req = http(app).post('/v1/admin/church-admin/ping');
    return bearer ? req.set('Authorization', bearer) : req;
  };

  it("sends a ping to the admin's church and reports the result", async () => {
    const res = await ping(admin).expect(200);
    expect(res.body).toEqual({ status: 'delivered', http_status: 200, error: null });
    expect(church.received).toHaveLength(1);
    expect(JSON.parse(church.received[0]!.body)).toMatchObject({ type: 'ping', data: {} });
  });

  it('reports a failure from Church Admin without failing the call', async () => {
    church.statuses = [500];
    const res = await ping(admin).expect(200);
    expect(res.body).toMatchObject({ status: 'failed', http_status: 500 });
  });

  it('refuses a session without the admin permission, and no session', async () => {
    const guardian = await signedInAccount(app, owner);
    await ping(guardian.bearer).expect(403);
    const notAdmin = await signedInAccount(app, owner, 'core-admin');
    await ping(notAdmin.bearer).expect(403);
    await ping().expect(401);
    expect(church.received).toHaveLength(0);
  });
});
