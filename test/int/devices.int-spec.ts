import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { PushSender } from '../../src/modules/notifications/application/push-sender';
import { pushFor } from '../../src/modules/notifications/domain/push';
import { SystemWork } from '../../src/platform/database/system-work';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-039 devices and push', () => {
  let app: INestApplication;
  let owner: PrismaClient;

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

  const register = (bearer: string, token: string, platform = 'android') =>
    http(app)
      .post('/v1/devices')
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), push_token: token, platform });
  const fakeToken = (n: string) => `fcm-token-${n}-${'x'.repeat(30)}`;

  it('registers a device for the makhdoum app account, once per token', async () => {
    const me = await signedInAccount(app, owner);
    const first = await register(me.bearer, fakeToken('a')).expect(200);
    expect(first.body).toMatchObject({ platform: 'android' });
    const again = await register(me.bearer, fakeToken('a')).expect(200);
    expect(again.body.id).toBe(first.body.id);
    await expect(owner.device.count()).resolves.toBe(1);
  });

  it('refuses Church Admin: its pushes are sent on its side', async () => {
    const servant = await signedInAccount(app, owner, 'church-admin');
    await register(servant.bearer, fakeToken('b')).expect(403);
  });

  it('removes a device on sign-out, only for its own account', async () => {
    const me = await signedInAccount(app, owner);
    const other = await signedInAccount(app, owner);
    const device = await register(me.bearer, fakeToken('c')).expect(200);
    await http(app)
      .delete(`/v1/devices/${device.body.id}`)
      .set('Authorization', other.bearer)
      .expect(404);
    await http(app)
      .delete(`/v1/devices/${device.body.id}`)
      .set('Authorization', me.bearer)
      .expect(204);
    await expect(owner.device.count()).resolves.toBe(0);
  });

  it('reaches the devices of every account linked to the profile (both parents)', async () => {
    const mother = await signedInAccount(app, owner);
    const father = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', mother.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    await asSystem(owner, DEV_TENANT_ID, (tx) =>
      tx.accountProfile.create({
        data: {
          accountId: father.accountId,
          profileId,
          tenantId: DEV_TENANT_ID,
          role: 'guardian',
        },
      }),
    );
    await register(mother.bearer, fakeToken('m1')).expect(200);
    await register(mother.bearer, fakeToken('m2'), 'ios').expect(200);
    await register(father.bearer, fakeToken('f1')).expect(200);

    // No FCM key in tests: the transport is a logged no-op, the addressing is real.
    const reached = await app
      .get(SystemWork)
      .forTenant(DEV_TENANT_ID, () =>
        app.get(PushSender).sendToProfile(profileId, pushFor(profileId, 'test', 'مينا', 'رسالة')),
      );
    expect(reached).toBe(3);
  });
});
