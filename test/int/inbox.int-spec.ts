import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotificationsService, NotifyInput } from '../../src/modules/notifications';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-040 inbox and notification preferences', () => {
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

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, DEV_TENANT_ID, fn);

  async function child() {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    return { ...me, profileId };
  }

  const notify = (profileId: string, over: Partial<NotifyInput> = {}) =>
    app.get(UnitOfWork).run({ tenantId: DEV_TENANT_ID, profileId }, () =>
      app.get(NotificationsService).notify({
        tenantId: DEV_TENANT_ID,
        profileId,
        kind: 'medal',
        title: 'مينا',
        body: 'مينا، مبروك! كسبت ميدالية جديدة',
        ...over,
      }),
    );

  it('writes the inbox item before the push, which leaves after the commit', async () => {
    const c = await child();
    const item = await notify(c.profileId);
    expect(item).not.toBeNull();
    const push = await stored((tx) =>
      tx.outbox.findFirstOrThrow({ where: { type: 'notification.push' } }),
    );
    expect(push.payload).toEqual({ profile_id: c.profileId, inbox_item_id: item!.id });
    await app.get(OutboxWorker).drain(50);
    await expect(
      stored((tx) => tx.outbox.count({ where: { type: 'notification.push', status: 'done' } })),
    ).resolves.toBe(1);
  });

  it('a kind that is off writes neither an inbox item nor a push', async () => {
    const c = await child();
    await http(app)
      .put(`/v1/profiles/${c.profileId}/notification-prefs`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), items: [{ kind: 'medal', enabled: false }] })
      .expect(200);
    await expect(notify(c.profileId)).resolves.toBeNull();
    await expect(stored((tx) => tx.inboxItem.count())).resolves.toBe(0);
    await expect(
      stored((tx) => tx.outbox.count({ where: { type: 'notification.push' } })),
    ).resolves.toBe(0);
  });

  it('sends one notification per dedupe key', async () => {
    const c = await child();
    await notify(c.profileId, { kind: 'tree_reminder', dedupeKey: 'tree:2026-11-21' });
    await expect(
      notify(c.profileId, { kind: 'tree_reminder', dedupeKey: 'tree:2026-11-21' }),
    ).resolves.toBeNull();
    await expect(stored((tx) => tx.inboxItem.count())).resolves.toBe(1);
  });

  it('pages the inbox, newest first', async () => {
    const c = await child();
    for (const n of [1, 2, 3]) await notify(c.profileId, { body: `رسالة ${n}` });
    const first = await http(app)
      .get(`/v1/profiles/${c.profileId}/inbox?limit=2`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(first.body.items.map((i: { body: string }) => i.body)).toEqual(['رسالة 3', 'رسالة 2']);
    expect(first.body.next_cursor).toBe(first.body.items[1].id);
    const second = await http(app)
      .get(`/v1/profiles/${c.profileId}/inbox?limit=2&cursor=${first.body.next_cursor}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(second.body).toMatchObject({ next_cursor: null });
    expect(second.body.items.map((i: { body: string }) => i.body)).toEqual(['رسالة 1']);
  });

  it('marks an item read, and refuses one of another profile', async () => {
    const c = await child();
    const other = await child();
    const item = await notify(c.profileId);
    const res = await http(app)
      .post(`/v1/profiles/${c.profileId}/inbox/${item!.id}/read`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID() })
      .expect(200);
    expect(res.body.read_at).not.toBeNull();
    await http(app)
      .post(`/v1/profiles/${other.profileId}/inbox/${item!.id}/read`)
      .set('Authorization', other.bearer)
      .send({ op_id: randomUUID() })
      .expect(404);
  });

  it('reads and sets preferences: defaults on, a time on the hour for timed kinds', async () => {
    const c = await child();
    const defaults = await http(app)
      .get(`/v1/profiles/${c.profileId}/notification-prefs`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(defaults.body.items).toContainEqual({
      kind: 'tree_reminder',
      enabled: true,
      time: '20:00',
    });
    expect(defaults.body.items).toContainEqual({ kind: 'medal', enabled: true, time: null });

    const set = await http(app)
      .put(`/v1/profiles/${c.profileId}/notification-prefs`)
      .set('Authorization', c.bearer)
      .send({
        op_id: randomUUID(),
        items: [{ kind: 'tree_reminder', enabled: true, time: '21:00' }],
      })
      .expect(200);
    expect(set.body.items).toContainEqual({ kind: 'tree_reminder', enabled: true, time: '21:00' });
  });

  it('refuses an unknown kind, a time for an untimed kind, and a time off the hour', async () => {
    const c = await child();
    const put = (items: object[]) =>
      http(app)
        .put(`/v1/profiles/${c.profileId}/notification-prefs`)
        .set('Authorization', c.bearer)
        .send({ op_id: randomUUID(), items });
    await put([{ kind: 'spam', enabled: true }]).expect(422);
    await put([{ kind: 'medal', enabled: true, time: '09:00' }]).expect(422);
    await put([{ kind: 'tree_reminder', enabled: true, time: '20:30' }]).expect(422);
  });
});
