import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { TreeReminder } from '../../src/modules/progress/application/tree-reminder';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { addDays, cairoHour, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

/** An instant today at the given Cairo hour (works in summer and winter time). */
function todayAt(hour: string): Date {
  const today = cairoToday();
  for (let utc = 0; utc < 24; utc++) {
    const t = new Date(`${today}T${String(utc).padStart(2, '0')}:10:00Z`);
    if (cairoToday(t) === today && cairoHour(t) === hour) return t;
  }
  throw new Error(`no instant today at ${hour}`);
}

describe('S-042 tree reminder', () => {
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
    await app.get(TreeReminder).remind(todayAt(hour));
    await app.get(OutboxWorker).drain(500);
  };
  const reminders = (profileId: string) =>
    stored((tx) => tx.inboxItem.findMany({ where: { profileId, kind: 'tree_reminder' } }));

  /** A child with complete days at the given offsets (0 = today). */
  async function child(completeDaysAgo: number[]) {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'كيرلس نبيل', stage: 'primary', role: 'guardian' })
      .expect(201);
    await stored(async (tx) => {
      const { programVersionId } = await tx.enrollment.findFirstOrThrow({ where: { profileId } });
      await tx.dayLog.createMany({
        data: completeDaysAgo.map((n) => ({
          tenantId: DEV_TENANT_ID,
          profileId,
          day: dayToDate(addDays(today, -n)),
          programVersionId,
          marks: COMPLETE,
          complete: true,
        })),
      });
    });
    const rebuild = () =>
      app
        .get(SystemWork)
        .forTenant(DEV_TENANT_ID, () =>
          app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, profileId),
        );
    await rebuild();
    // Every day before today has closed, as after last night's close: the thirst counts.
    await stored((tx) =>
      tx.progress.update({
        where: { profileId },
        data: { closedThrough: dayToDate(addDays(today, -1)) },
      }),
    );
    await rebuild();
    return { ...me, profileId };
  }

  // The tree's last day (owner's tree rules of 27 November 2026, design sections 8 and 13): a
  // seed lasts 7 days, so a last complete day 8 days ago makes today its last day.
  it('reminds a profile whose tree is on its last day, at 20:00, once a day', async () => {
    const c = await child([8]);
    await remindAt('20:00');
    const sent = await reminders(c.profileId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: 'كيرلس', dedupeKey: `tree_reminder:${today}` });
    expect(sent[0]?.body.startsWith('كيرلس، ')).toBe(true);

    await remindAt('20:00'); // the job again: nothing new
    await remindAt('21:00');
    expect(await reminders(c.profileId)).toHaveLength(1);
  });

  it('sends nothing when today is complete, the tree is dead, or there is no tree', async () => {
    const done = await child([1, 0]);
    const noTree = await child([]);
    const dead = await child([12]);
    await stored((tx) =>
      tx.progress.update({ where: { profileId: dead.profileId }, data: { treeDead: true } }),
    );
    await remindAt('20:00');
    for (const c of [done, noTree, dead]) expect(await reminders(c.profileId)).toEqual([]);
  });

  it('sends nothing to a tree that drank yesterday or is wilting, days before its last day', async () => {
    const watered = await child([2, 1]);
    const wilting = await child([4]);
    await remindAt('20:00');
    for (const c of [watered, wilting]) expect(await reminders(c.profileId)).toEqual([]);
  });

  it('respects the preferences: off, or at another hour', async () => {
    const off = await child([8]);
    const later = await child([8]);
    const prefs = (c: { bearer: string; profileId: string }, item: object) =>
      http(app)
        .put(`/v1/profiles/${c.profileId}/notification-prefs`)
        .set('Authorization', c.bearer)
        .send({ op_id: randomUUID(), items: [item] })
        .expect(200);
    await prefs(off, { kind: 'tree_reminder', enabled: false });
    await prefs(later, { kind: 'tree_reminder', enabled: true, time: '22:00' });

    await remindAt('20:00');
    expect(await reminders(off.profileId)).toEqual([]);
    expect(await reminders(later.profileId)).toEqual([]);

    await remindAt('22:00');
    expect(await reminders(later.profileId)).toHaveLength(1);
    expect(await reminders(off.profileId)).toEqual([]);
  });
});
