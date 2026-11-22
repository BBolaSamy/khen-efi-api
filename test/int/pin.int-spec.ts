import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { SessionService } from '../../src/modules/identity/application/session.service';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-038 PIN per profile', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(() => resetDatabase(owner));

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, DEV_TENANT_ID, fn);

  /** A teenager's profile on the family account, and a second session (the mother's phone). */
  async function family() {
    const teen = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', teen.bearer)
      .send({ op_id: profileId, display_name: 'مارينا عادل', stage: 'secondary', role: 'self' })
      .expect(201);
    const other = await app
      .get(UnitOfWork)
      .run({}, () => app.get(SessionService).issue(teen.accountId, 'makhdoum-app'));
    return { profileId, teen: teen.bearer, mother: `Bearer ${other.accessToken}` };
  }

  const setPin = (bearer: string, profileId: string, pin: string | null) =>
    http(app)
      .put(`/v1/profiles/${profileId}/pin`)
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), pin });
  const unlock = (bearer: string, profileId: string, pin: string) =>
    http(app).post(`/v1/profiles/${profileId}/unlock`).set('Authorization', bearer).send({ pin });
  const readDay = (bearer: string, profileId: string) =>
    http(app).get(`/v1/profiles/${profileId}/days/${today}`).set('Authorization', bearer);
  const unlockAfterWait = (profileId: string) =>
    stored((tx) =>
      tx.profile.update({
        where: { id: profileId },
        data: { pinLockedUntil: new Date(Date.now() - 1000) },
      }),
    );

  it('stores the PIN hashed, and the picker shows the lock', async () => {
    const f = await family();
    await setPin(f.teen, f.profileId, '2468').expect(200, { pin_protected: true });
    const profile = await stored((tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: f.profileId } }),
    );
    expect(profile.pinHash).toMatch(/^scrypt:/);
    expect(profile.pinHash).not.toContain('2468');
    const list = await http(app).get('/v1/profiles').set('Authorization', f.mother).expect(200);
    expect(list.body.items[0]).toMatchObject({ id: f.profileId, pin_protected: true });
  });

  it('closes every route of the profile to another session until it unlocks, guardians included', async () => {
    const f = await family();
    await setPin(f.teen, f.profileId, '2468').expect(200);
    await readDay(f.teen, f.profileId).expect(200); // the session that set it stays in

    const refused = await readDay(f.mother, f.profileId).expect(403);
    expect(refused.body.error.code).toBe('profile_locked');
    await http(app)
      .get(`/v1/profiles/${f.profileId}/progress`)
      .set('Authorization', f.mother)
      .expect(403);
    await setPin(f.mother, f.profileId, null).expect(403); // cannot remove it either

    const res = await unlock(f.mother, f.profileId, '2468').expect(200);
    expect(new Date(res.body.unlocked_until).getTime()).toBeGreaterThan(Date.now());
    await readDay(f.mother, f.profileId).expect(200);
  });

  it('the unlock expires', async () => {
    const f = await family();
    await setPin(f.teen, f.profileId, '2468').expect(200);
    await unlock(f.mother, f.profileId, '2468').expect(200);
    await owner.profileUnlock.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await readDay(f.mother, f.profileId).expect(403);
  });

  it('removing the PIN opens the profile again for everyone', async () => {
    const f = await family();
    await setPin(f.teen, f.profileId, '2468').expect(200);
    await setPin(f.teen, f.profileId, null).expect(200, { pin_protected: false });
    await readDay(f.mother, f.profileId).expect(200);
  });

  it('counts wrong PINs and locks the profile for a growing delay', async () => {
    const f = await family();
    await setPin(f.teen, f.profileId, '2468').expect(200);
    const first = await unlock(f.mother, f.profileId, '1111').expect(403);
    expect(first.body.error).toMatchObject({
      code: 'forbidden',
      details: { tries_before_lock: 2 },
    });
    await unlock(f.mother, f.profileId, '1111').expect(403);
    const third = await unlock(f.mother, f.profileId, '1111').expect(429);
    expect(third.body.error.details.retry_after_seconds).toBe(60);

    // Locked: even the right PIN waits.
    await unlock(f.mother, f.profileId, '2468').expect(429);

    // After the wait, another wrong PIN doubles the lock.
    await unlockAfterWait(f.profileId);
    const fourth = await unlock(f.mother, f.profileId, '1111').expect(429);
    expect(fourth.body.error.details.retry_after_seconds).toBe(120);

    // The right PIN after the wait resets the count.
    await unlockAfterWait(f.profileId);
    await unlock(f.mother, f.profileId, '2468').expect(200);
    const profile = await stored((tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: f.profileId } }),
    );
    expect(profile.pinFailures).toBe(0);
  });

  it('refuses a PIN that is not 4 to 6 digits', async () => {
    const f = await family();
    const res = await setPin(f.teen, f.profileId, '12').expect(422);
    expect(res.body.error.details.fields[0].field).toBe('pin');
  });
});
