import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const UID = 'servant-uid-1';

describe('S-051 users sync and servant provisioning', () => {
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
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);

  const servantPerson = (over: Record<string, unknown> = {}) =>
    integrationPut(
      app,
      'people/900',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, ...over }),
    );
  const user = (state: string, updatedAt = '2026-11-21T09:00:00Z', personRef = '900') =>
    integrationPut(app, `users/${UID}`, {
      person_ref: personRef,
      email: 'servant@example.test',
      state,
      updated_at: updatedAt,
    });
  const exchange = async () =>
    http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: await signedIn(CHURCH_ADMIN_PROJECT, UID), client_app: 'church-admin' });

  it('before the sync, the exchange answers user_not_provisioned', async () => {
    const res = await exchange();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('user_not_provisioned');
  });

  it("an approved user gets an account, Church Admin's identity and his profile on the servant program", async () => {
    await servantPerson().expect(200);
    const res = await user('approved').expect(200);
    expect(res.body).toEqual({ uid: UID, applied: true, state: 'provisioned' });

    const identity = await owner.accountIdentity.findFirstOrThrow({ where: { subject: UID } });
    expect(identity.provider).toBe(`firebase:${CHURCH_ADMIN_PROJECT}`);
    const links = await stored((tx) => tx.accountProfile.findMany());
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ accountId: identity.accountId, role: 'self' });

    const signedInRes = await exchange();
    expect(signedInRes.status).toBe(200);
    const profiles = await http(app)
      .get('/v1/profiles')
      .set('Authorization', `Bearer ${signedInRes.body.access_token}`)
      .expect(200);
    expect(profiles.body.items).toEqual([
      expect.objectContaining({ display_name: 'بيشوي سمير حنا', role: 'self', stage: 'servant' }),
    ]);
    // The email is never kept.
    const everything = JSON.stringify(
      await stored((tx) => Promise.all([tx.pendingRecord.findMany(), tx.syncState.findMany()])),
    );
    expect(everything).not.toContain('example.test');
  });

  it('a disabled user loses his sessions and his refresh is refused', async () => {
    await servantPerson().expect(200);
    await user('approved').expect(200);
    const session = (await exchange()).body as { refresh_token: string };

    const res = await user('disabled', '2026-11-21T10:00:00Z').expect(200);
    expect(res.body).toMatchObject({ applied: true, state: 'disabled' });
    await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: session.refresh_token })
      .expect(401);
    expect((await exchange()).status).toBe(401);
    await expect(owner.session.count({ where: { revokedAt: null } })).resolves.toBe(0);

    // Approved again: he can sign in again.
    await user('approved', '2026-11-21T11:00:00Z').expect(200);
    expect((await exchange()).status).toBe(200);
  });

  it('an unapproved user cannot sign in', async () => {
    await servantPerson().expect(200);
    await user('pending').expect(200);
    expect((await exchange()).status).toBe(403);
  });

  it('a user whose person has not arrived is kept, and completed when the person arrives', async () => {
    const res = await user('approved').expect(202);
    expect(res.body).toMatchObject({ applied: true, state: 'waiting_for_person' });
    expect((await exchange()).body.error.code).toBe('user_not_provisioned');
    await expect(stored((tx) => tx.pendingRecord.count())).resolves.toBe(1);

    await servantPerson().expect(200);
    await expect(stored((tx) => tx.pendingRecord.count())).resolves.toBe(0);
    expect((await exchange()).status).toBe(200);
  });

  it('a pending user disabled before his person arrives is never provisioned', async () => {
    await user('approved').expect(202);
    await user('disabled', '2026-11-21T10:00:00Z').expect(200);
    await servantPerson().expect(200);
    expect((await exchange()).status).toBe(403);
  });

  it('an older user record changes nothing', async () => {
    await servantPerson().expect(200);
    await user('approved', '2026-11-21T10:00:00Z').expect(200);
    const late = await user('disabled', '2026-11-20T10:00:00Z').expect(200);
    expect(late.body).toMatchObject({ applied: false, state: null });
    expect((await exchange()).status).toBe(200);
  });

  it('refuses an unknown state and a malformed person_ref with 422', async () => {
    await user('banned').expect(422);
    await user('approved', '2026-11-21T09:00:00Z', 'bad ref!').expect(422);
  });
});
