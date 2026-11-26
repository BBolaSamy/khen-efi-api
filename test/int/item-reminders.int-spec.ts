import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { ItemReminders } from '../../src/modules/notifications/application/item-reminders';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { cairoHour, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

/** An instant today at the given Cairo hour (works in summer and winter time). */
function todayAt(hour: string): Date {
  const today = cairoToday();
  for (let utc = 0; utc < 24; utc++) {
    const t = new Date(`${today}T${String(utc).padStart(2, '0')}:10:00Z`);
    if (cairoToday(t) === today && cairoHour(t) === hour) return t;
  }
  throw new Error(`no instant today at ${hour}`);
}

/*
 * Design section 13, as changed on 26 November 2026: every reminder is a push from the
 * server. Each item of the rule is reminded at its time, only while unfinished.
 */
describe('item reminders by push', () => {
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
  const remindAt = async (hour: string) => {
    await app.get(ItemReminders).remind(todayAt(hour));
    await app.get(OutboxWorker).drain(500);
  };
  const sent = (profileId: string) =>
    stored((tx) =>
      tx.inboxItem.findMany({
        where: { profileId, kind: 'item_reminder' },
        orderBy: { id: 'asc' },
      }),
    );

  async function child() {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'كيرلس نبيل', stage: 'primary', role: 'guardian' })
      .expect(201);
    const path = `/v1/profiles/${profileId}/item-reminders`;
    return {
      profileId,
      get: () => http(app).get(path).set('Authorization', me.bearer),
      put: (items: object[]) =>
        http(app).put(path).set('Authorization', me.bearer).send({ op_id: randomUUID(), items }),
      mark: (item: string, value: number) =>
        http(app)
          .post(`/v1/profiles/${profileId}/days/${today}/marks`)
          .set('Authorization', me.bearer)
          .send({ op_id: randomUUID(), item, value })
          .expect(200),
      prefs: (items: object[]) =>
        http(app)
          .put(`/v1/profiles/${profileId}/notification-prefs`)
          .set('Authorization', me.bearer)
          .send({ op_id: randomUUID(), items })
          .expect(200),
    };
  }

  it("lists every item of the stage with the stage's time", async () => {
    const c = await child();
    const res = await c.get().expect(200);
    expect(res.body.items).toHaveLength(11);
    expect(res.body.items).toContainEqual({
      key: 'prayer_prime',
      enabled: true,
      time: '06:00',
      default_time: '06:00',
    });
    expect(res.body.items).toContainEqual({
      key: 'metanoia',
      enabled: true,
      time: null,
      default_time: null,
    });
  });

  it('pushes an unfinished item at its hour, once, with the owner name first', async () => {
    const c = await child();
    await remindAt('06:00');
    await remindAt('06:00');
    const items = await sent(c.profileId);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'كيرلس',
      data: { items: 'prayer_prime', day: today },
      dedupeKey: `item_reminder:${today}:06:00`,
    });
    expect(items[0]?.body.startsWith('كيرلس، ')).toBe(true);
    // The push leaves after the inbox item (design section 13: inbox first).
    await expect(owner.outbox.count({ where: { type: 'notification.push' } })).resolves.toBe(1);
  });

  it('never reminds of an item already done today', async () => {
    const c = await child();
    await c.mark('prayer_prime', 1);
    await remindAt('06:00');
    await expect(sent(c.profileId)).resolves.toHaveLength(0);
  });

  it('follows the time the profile chose, a reset, and an item turned off', async () => {
    const c = await child();
    const moved = await c.put([{ key: 'bible', enabled: true, time: '07:00' }]).expect(200);
    expect(moved.body.items).toContainEqual({
      key: 'bible',
      enabled: true,
      time: '07:00',
      default_time: '21:00',
    });
    await remindAt('21:00');
    await expect(sent(c.profileId)).resolves.toHaveLength(0);
    await remindAt('07:00');
    expect((await sent(c.profileId)).map((i) => i.data)).toEqual([{ items: 'bible', day: today }]);

    const reset = await c.put([{ key: 'bible', enabled: true, time: null }]).expect(200);
    expect(reset.body.items).toContainEqual(
      expect.objectContaining({ key: 'bible', time: '21:00' }),
    );

    await c.put([{ key: 'prayer_sext', enabled: false }]).expect(200);
    await remindAt('12:00');
    await expect(sent(c.profileId)).resolves.toHaveLength(1);
  });

  it('sends none when the profile turned item reminders off', async () => {
    const c = await child();
    await c.prefs([{ kind: 'item_reminder', enabled: false }]);
    await remindAt('06:00');
    await expect(sent(c.profileId)).resolves.toHaveLength(0);
  });

  it('refuses an item the stage does not offer, or a time off the hour', async () => {
    const c = await child();
    const unknown = await c.put([{ key: 'psalm', enabled: true }]).expect(422);
    expect(unknown.body.error.code).toBe('validation_failed');
    await c.put([{ key: 'bible', enabled: true, time: '07:30' }]).expect(422);
  });
});
