import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { FastReminders } from '../../src/modules/notifications/application/fast-reminders';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

/** Winter dates: Cairo is UTC+2, so 05:00Z is 07:00 in Cairo. */
const FRIDAY_7AM = new Date('2026-01-09T05:00:00Z');
const NATIVITY_EVE_7AM = new Date('2026-11-24T05:00:00Z');
const PALM_SUNDAY_7AM = new Date('2026-04-05T05:00:00Z');
const THURSDAY_7AM = new Date('2026-01-08T05:00:00Z');

/**
 * S-084 «تذكيرات الصوم»: a push on the Wednesday and Friday fasts, the eve of each big fast
 * and the stations of Great Lent, at the hour the profile chose (07:00 by default).
 */
describe('S-084 fasting reminders', () => {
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
  const reminders = (profileId: string) =>
    stored((tx) =>
      tx.inboxItem.findMany({
        where: { profileId, kind: 'fast_reminder' },
        orderBy: { createdAt: 'asc' },
      }),
    );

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

  it('on a Friday fast, once, at 07:00', async () => {
    const c = await child();
    const job = app.get(FastReminders);
    await expect(job.remind(new Date('2026-01-09T04:00:00Z'))).resolves.toBe(0);
    await expect(job.remind(FRIDAY_7AM)).resolves.toBe(1);
    await job.remind(FRIDAY_7AM);
    const items = await reminders(c.profileId);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'مينا',
      body: 'مينا، النهارده صوم، ربنا يقوّي صومك',
      data: { day: '2026-01-09' },
    });
  });

  it('the eve of a big fast and a station of Great Lent; nothing on an ordinary day', async () => {
    const c = await child();
    const job = app.get(FastReminders);
    await expect(job.remind(THURSDAY_7AM)).resolves.toBe(0);
    await job.remind(NATIVITY_EVE_7AM);
    await job.remind(PALM_SUNDAY_7AM);
    const items = await reminders(c.profileId);
    expect(items.map((i) => i.body)).toEqual([
      'مينا، بكرة يبدأ صوم الميلاد، ربنا يبارك صومك',
      'مينا، النهارده أحد الشعانين، ربنا يبارك صومك',
    ]);
    expect(items.map((i) => i.data)).toEqual([
      { day: '2026-11-24', fast: 'nativity' },
      { day: '2026-04-05', station: 'palm_sunday' },
    ]);
  });

  it('follows the hour the profile chose, and stays silent when turned off', async () => {
    const c = await child();
    const prefs = (items: object[]) =>
      http(app)
        .put(`/v1/profiles/${c.profileId}/notification-prefs`)
        .set('Authorization', c.bearer)
        .send({ op_id: randomUUID(), items })
        .expect(200);
    const defaults = await http(app)
      .get(`/v1/profiles/${c.profileId}/notification-prefs`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(defaults.body.items).toContainEqual({
      kind: 'fast_reminder',
      enabled: true,
      time: '07:00',
    });
    await prefs([{ kind: 'fast_reminder', enabled: true, time: '21:00' }]);
    const job = app.get(FastReminders);
    await expect(job.remind(FRIDAY_7AM)).resolves.toBe(0);
    await expect(job.remind(new Date('2026-01-09T19:00:00Z'))).resolves.toBe(1);
    await prefs([{ kind: 'fast_reminder', enabled: false, time: '21:00' }]);
    await expect(job.remind(new Date('2026-01-16T19:00:00Z'))).resolves.toBe(0);
    expect(await reminders(c.profileId)).toHaveLength(1);
  });
});
