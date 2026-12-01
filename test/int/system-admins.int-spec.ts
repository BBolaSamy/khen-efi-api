import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { SystemAdminsService } from '../../src/modules/identity/application/system-admins.service';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';
import { ADMIN_PASSWORD, systemAdminSession } from './system-admin';

const AT = '2026-12-01T09:00:00Z';
const OTHER_CHURCH = '01937000-0000-7000-8000-0000000000f3';

describe('S-106 system admins: the dashboard signs in on its own, across every church', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let admins: SystemAdminsService;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    admins = app.get(SystemAdminsService);
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    await integrationPut(app, 'people/5512', { ...personBody(), updated_at: AT }).expect(200);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const signIn = (email: string, password: string) =>
    http(app).post('/v1/admin/auth/sign-in').send({ email, password });

  it('the server command invites the first owner; he sets his password and is in', async () => {
    const invite = await admins.createInvite(null, 'Owner@Example.test', 'owner');
    expect(invite).toMatchObject({ email: 'owner@example.test', role: 'owner' });
    expect(invite.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const res = await http(app)
      .post('/v1/admin/auth/accept-invite')
      .send({ token: invite.token, password: ADMIN_PASSWORD })
      .expect(200);
    expect(res.body).toMatchObject({ token_type: 'Bearer', expires_in: 900 });
    const me = await http(app)
      .get('/v1/admin/me')
      .set('Authorization', `Bearer ${res.body.access_token as string}`)
      .expect(200);
    expect(me.body).toEqual({
      account_id: res.body.account_id,
      email: 'owner@example.test',
      role: 'owner',
    });
    // The password is stored as a scrypt hash, and the token only as its hash.
    const row = await owner.systemAdmin.findFirstOrThrow();
    expect(row.passwordHash).toMatch(/^scrypt2:/);
    expect(row.passwordHash).not.toContain(ADMIN_PASSWORD);
    const stored = await owner.systemAdminInvite.findFirstOrThrow();
    expect(stored.tokenHash).not.toBe(invite.token);
    // An invite works once.
    await http(app)
      .post('/v1/admin/auth/accept-invite')
      .send({ token: invite.token, password: ADMIN_PASSWORD })
      .expect(401);
  });

  it('signs in with email and password; a wrong one gets the same answer as an unknown email', async () => {
    const { email } = await systemAdminSession(app);
    const ok = await signIn(email.toUpperCase(), ADMIN_PASSWORD).expect(200);
    expect(ok.body.access_token).toEqual(expect.any(String));
    const wrong = await signIn(email, 'not-the-password').expect(401);
    const unknown = await signIn('nobody@example.test', 'not-the-password').expect(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('locks an email after five wrong passwords in a row', async () => {
    const { email } = await systemAdminSession(app);
    for (let i = 0; i < 5; i++) await signIn(email, `wrong-${i}-password`).expect(401);
    const locked = await signIn(email, ADMIN_PASSWORD).expect(429);
    expect(locked.body.error.details.retry_after_seconds).toBeGreaterThan(0);
  });

  it('refuses a short password, an expired invite and a made-up token', async () => {
    const short = await admins.createInvite(null, 'short@example.test', 'admin');
    await http(app)
      .post('/v1/admin/auth/accept-invite')
      .send({ token: short.token, password: 'short' })
      .expect(422);
    const old = await admins.createInvite(
      null,
      'late@example.test',
      'admin',
      new Date(Date.now() - 8 * 24 * 3600 * 1000),
    );
    await http(app)
      .post('/v1/admin/auth/accept-invite')
      .send({ token: old.token, password: ADMIN_PASSWORD })
      .expect(401);
    await http(app)
      .post('/v1/admin/auth/accept-invite')
      .send({ token: 'x'.repeat(43), password: ADMIN_PASSWORD })
      .expect(401);
  });

  it('the owner invites an admin; an admin cannot invite; both are listed without secrets', async () => {
    const boss = await systemAdminSession(app, { email: 'boss@example.test' });
    const invite = await http(app)
      .post('/v1/admin/invites')
      .set('Authorization', boss.bearer)
      .send({ op_id: randomUUID(), email: 'helper@example.test' })
      .expect(201);
    expect(invite.body).toMatchObject({ email: 'helper@example.test', role: 'admin' });
    const helper = await http(app)
      .post('/v1/admin/auth/accept-invite')
      .send({ token: invite.body.token, password: ADMIN_PASSWORD })
      .expect(200);
    const helperBearer = `Bearer ${helper.body.access_token as string}`;
    await http(app)
      .post('/v1/admin/invites')
      .set('Authorization', helperBearer)
      .send({ op_id: randomUUID(), email: 'third@example.test' })
      .expect(403);
    const list = await http(app)
      .get('/v1/admin/admins')
      .set('Authorization', boss.bearer)
      .expect(200);
    expect(
      list.body.items.map((a: { email: string; role: string }) => `${a.email} ${a.role}`),
    ).toEqual(['boss@example.test owner', 'helper@example.test admin']);
    expect(JSON.stringify(list.body)).not.toMatch(/scrypt|password|token/);
  });

  it('the owner disables an admin: his sessions end and he cannot sign in; never himself', async () => {
    const boss = await systemAdminSession(app, { email: 'boss@example.test' });
    const helper = await systemAdminSession(app, { email: 'helper@example.test', role: 'admin' });
    await http(app)
      .put(`/v1/admin/admins/${helper.accountId}/state`)
      .set('Authorization', boss.bearer)
      .send({ op_id: randomUUID(), state: 'disabled' })
      .expect(200);
    await signIn('helper@example.test', ADMIN_PASSWORD).expect(401);
    await http(app).get('/v1/admin/me').set('Authorization', helper.bearer).expect(403);
    await http(app)
      .put(`/v1/admin/admins/${boss.accountId}/state`)
      .set('Authorization', boss.bearer)
      .send({ op_id: randomUUID(), state: 'disabled' })
      .expect(422);
  });

  it('changes the password: the old one stops working', async () => {
    const me = await systemAdminSession(app);
    const res = await http(app)
      .put('/v1/admin/me/password')
      .set('Authorization', me.bearer)
      .send({
        op_id: randomUUID(),
        current_password: ADMIN_PASSWORD,
        new_password: 'another-pass-22',
      })
      .expect(200);
    expect(res.body.access_token).toEqual(expect.any(String));
    await signIn(me.email, ADMIN_PASSWORD).expect(401);
    await signIn(me.email, 'another-pass-22').expect(200);
  });

  it("is not Church Admin's: its users cannot reach the dashboard, even with admin: true", async () => {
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
      .expect(403);
    expect(res.body.error.message).toMatch(/sign-in/);
  });

  it('sees every church, and picks one with ?church=', async () => {
    const me = await systemAdminSession(app);
    const one = await http(app)
      .get('/v1/admin/churches')
      .set('Authorization', me.bearer)
      .expect(200);
    expect(one.body.items).toEqual([{ id: CHURCH_ID, name: expect.any(String) }]);
    // With one church, it is the default.
    await http(app).get('/v1/admin/features').set('Authorization', me.bearer).expect(200);

    await owner.tenant.create({ data: { id: OTHER_CHURCH, name: 'كنيسة تانية' } });
    await http(app).get('/v1/admin/features').set('Authorization', me.bearer).expect(422);
    const picked = await http(app)
      .get(`/v1/admin/stats?church=${OTHER_CHURCH}`)
      .set('Authorization', me.bearer)
      .expect(200);
    expect(picked.body.totals.profiles).toBe(0);
    const mine = await http(app)
      .get(`/v1/admin/stats?church=${CHURCH_ID}`)
      .set('Authorization', me.bearer)
      .expect(200);
    expect(mine.body.totals.profiles).toBe(1);
    await http(app)
      .get(`/v1/admin/features?church=${randomUUID()}`)
      .set('Authorization', me.bearer)
      .expect(404);
  });
});
