import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

describe('S-036 open a servant profile in the makhdoum app', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let servant: string;
  let servantProfile: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    await integrationPut(
      app,
      'people/900',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
    ).expect(200);
    servant = await servantSession(app, 'uid-900', '900');
    servantProfile = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '900' } }),
      )
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const makeCode = async (bearer = servant, profileId = servantProfile, status = 200) =>
    (
      await http(app)
        .post(`/v1/profiles/${profileId}/claim-code`)
        .set('Authorization', bearer)
        .send({ op_id: randomUUID() })
        .expect(status)
    ).body as { code: string; expires_at: string };
  const claim = (bearer: string, code: string, opId = randomUUID()) =>
    http(app).post('/v1/profiles/claim').set('Authorization', bearer).send({ op_id: opId, code });

  it('Church Admin makes a short code valid for 10 minutes on the own profile', async () => {
    const before = Date.now();
    const { code, expires_at } = await makeCode();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const minutes = (new Date(expires_at).getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThan(9.9);
    expect(minutes).toBeLessThanOrEqual(10.01);
    // Only the code's HMAC is stored.
    const row = await owner.claimCode.findFirstOrThrow();
    expect(JSON.stringify(row)).not.toContain(code.replace('-', ''));
  });

  it('the makhdoum app claims it: the account opens the profile as self', async () => {
    const { code } = await makeCode();
    const parent = await signedInAccount(app, owner);
    const opId = randomUUID();
    const res = await claim(parent.bearer, code.toLowerCase(), opId).expect(200);
    expect(res.body).toEqual({ profile_id: servantProfile, role: 'self' });
    const profiles = await http(app)
      .get('/v1/profiles')
      .set('Authorization', parent.bearer)
      .expect(200);
    expect(profiles.body.items).toEqual([
      expect.objectContaining({ id: servantProfile, role: 'self', stage: 'servant' }),
    ]);
    // The same claim again returns its answer; anyone else gets 422.
    await claim(parent.bearer, code, opId).expect(200);
    const other = await signedInAccount(app, owner);
    expect((await claim(other.bearer, code).expect(422)).body.error.code).toBe('validation_failed');
  });

  it('an expired code is 422', async () => {
    const { code } = await makeCode();
    await owner.claimCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const parent = await signedInAccount(app, owner);
    await claim(parent.bearer, code).expect(422);
  });

  it('wrong codes are rate limited', async () => {
    const parent = await signedInAccount(app, owner);
    for (let i = 0; i < 5; i++) await claim(parent.bearer, 'ABCD-EFGH').expect(422);
    const { code } = await makeCode();
    await claim(parent.bearer, code).expect(429);
  });

  it('only the owner from Church Admin makes a code, and Church Admin cannot claim', async () => {
    const parent = await signedInAccount(app, owner);
    const { code } = await makeCode();
    await claim(parent.bearer, code).expect(200);
    // The makhdoum-app session opens the profile now, but may not make codes for it.
    await makeCode(parent.bearer, servantProfile, 403);
    await claim(servant, 'ABCD-EFGH').expect(403);
  });

  it('every table with profile_id has row-level security, except the two credential tables', async () => {
    const rows = await owner.$queryRaw<{ table: string }[]>`
      SELECT c.relname AS table
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'profile_id' AND NOT a.attisdropped
       WHERE c.relkind = 'r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
       ORDER BY 1`;
    // claim_code (S-036) and profile_unlock (S-038) are credentials, like session: looked up
    // by a hash or a session id, they hold no personal or spiritual data.
    expect(rows.map((r) => r.table)).toEqual(['claim_code', 'profile_unlock']);
  });
});
