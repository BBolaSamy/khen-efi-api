import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { AccessTokens } from '../../src/platform/auth/access-token';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { ownerClient, resetDatabase } from './db';
import {
  CHURCH_ADMIN_PROJECT,
  clearEmulator,
  emulatorIdToken,
  emulatorUser,
  MAKHDOUM_PROJECT,
  signedIn,
} from './firebase-tokens';
import { http } from './http';

describe('S-011 exchange a Firebase token for a Core session', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await Promise.all([clearEmulator(MAKHDOUM_PROJECT), clearEmulator(CHURCH_ADMIN_PROJECT)]);
    app.get(RateLimiter).reset();
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const exchange = (idToken: string, clientApp = 'makhdoum-app') =>
    http(app).post('/v1/auth/exchange').send({ id_token: idToken, client_app: clientApp });

  it('makhdoum app: the first exchange creates the account and identity, later ones find it', async () => {
    const token = await signedIn(MAKHDOUM_PROJECT, 'uid-mina');
    const first = await exchange(token).expect(200);
    expect(first.body).toMatchObject({ token_type: 'Bearer', expires_in: 900 });

    const identities = await owner.accountIdentity.findMany();
    expect(identities).toEqual([
      expect.objectContaining({ provider: 'firebase:demo-makhdoum', subject: 'uid-mina' }),
    ]);

    const second = await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-mina')).expect(200);
    const tokens = app.get(AccessTokens);
    const a = await tokens.verify(first.body.access_token);
    const b = await tokens.verify(second.body.access_token);
    expect(b.accountId).toBe(a.accountId);
    expect(b).toMatchObject({
      clientApp: 'makhdoum-app',
      scopes: ['profiles', 'notebook', 'devices'],
    });
    await expect(owner.account.count()).resolves.toBe(1);
  });

  it("verifies against the client app's own project only", async () => {
    const fromOtherProject = await signedIn(CHURCH_ADMIN_PROJECT, 'uid-mina');
    const res = await exchange(fromOtherProject, 'makhdoum-app').expect(401);
    expect(res.body.error.code).toBe('unauthenticated');
    await expect(owner.account.count()).resolves.toBe(0);
  });

  it('refuses an expired token and a malformed one with 401 unauthenticated', async () => {
    const twoHoursAgo = Math.floor(Date.now() / 1000) - 7200;
    const expired = emulatorIdToken(MAKHDOUM_PROJECT, 'uid-mina', { issuedAt: twoHoursAgo });
    expect((await exchange(expired).expect(401)).body.error.code).toBe('unauthenticated');
    expect((await exchange('not-a-firebase-token-at-all').expect(401)).body.error.code).toBe(
      'unauthenticated',
    );
  });

  it('Church Admin: an unknown uid gets 403 user_not_provisioned and nothing is created', async () => {
    const res = await exchange(
      await signedIn(CHURCH_ADMIN_PROJECT, 'uid-servant'),
      'church-admin',
    ).expect(403);
    expect(res.body.error.code).toBe('user_not_provisioned');
    await expect(owner.account.count()).resolves.toBe(0);
    await expect(owner.session.count()).resolves.toBe(0);
  });

  it('Church Admin: a provisioned uid signs in with the supervision scope', async () => {
    await owner.account.create({
      data: {
        identities: { create: { provider: 'firebase:demo-church-admin', subject: 'uid-servant' } },
      },
    });
    const res = await exchange(
      await signedIn(CHURCH_ADMIN_PROJECT, 'uid-servant'),
      'church-admin',
    ).expect(200);
    const claims = await app.get(AccessTokens).verify(res.body.access_token);
    expect(claims.scopes).toContain('supervision');
  });

  it('refuses a user unknown to Firebase, and one disabled in Firebase', async () => {
    await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-ghost')).expect(401);
    await emulatorUser(MAKHDOUM_PROJECT, 'uid-blocked', { disabled: true });
    await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-blocked')).expect(401);
    await expect(owner.account.count()).resolves.toBe(0);
  });

  it('refuses an unknown client app with validation_failed', async () => {
    const res = await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-mina'), 'other-app').expect(
      422,
    );
    expect(res.body.error.details.fields[0].field).toBe('client_app');
  });

  it('limits exchanges per identity', async () => {
    await emulatorUser(MAKHDOUM_PROJECT, 'uid-busy');
    await emulatorUser(MAKHDOUM_PROJECT, 'uid-calm');
    for (let i = 0; i < 10; i++) {
      await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-busy')).expect(200);
    }
    const res = await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-busy')).expect(429);
    expect(res.body.error.code).toBe('rate_limited');
    // Another identity from the same address is still served.
    await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-calm')).expect(200);
  });

  it('limits exchanges per IP address, even with bad tokens', async () => {
    for (let i = 0; i < 30; i++) await exchange('bad-token-from-one-address').expect(401);
    const res = await exchange(emulatorIdToken(MAKHDOUM_PROJECT, 'uid-mina')).expect(429);
    expect(res.body.error.code).toBe('rate_limited');
  });
});
