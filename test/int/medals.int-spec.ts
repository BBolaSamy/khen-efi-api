import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

describe('S-022 medals', () => {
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
  const deliver = () => app.get(OutboxWorker).drain(500);
  const awardedKeys = async (profileId: string) =>
    (
      await stored((tx) =>
        tx.medalAward.findMany({ where: { profileId }, orderBy: { medalKey: 'asc' } }),
      )
    ).map((a) => a.medalKey);

  /** A child enrolled `enrolledDaysAgo` days ago, with complete days at the given offsets. */
  async function child(enrolledDaysAgo: number, completeDaysAgo: number[]) {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    const enrolledOn = dayToDate(addDays(today, -enrolledDaysAgo));
    const { programVersionId } = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId } }),
    );
    await stored(async (tx) => {
      await tx.enrollment.updateMany({
        where: { profileId },
        data: { levelSince: enrolledOn, startedAt: enrolledOn },
      });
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
    await app
      .get(SystemWork)
      .forTenant(DEV_TENANT_ID, () =>
        app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, profileId),
      );
    return { ...me, profileId };
  }

  async function completeToday(c: { bearer: string; profileId: string }) {
    for (const [item, value] of Object.entries(COMPLETE)) {
      await http(app)
        .post(`/v1/profiles/${c.profileId}/days/${today}/marks`)
        .set('Authorization', c.bearer)
        .send({ op_id: randomUUID(), item, value })
        .expect(200);
    }
  }

  it('judges medals after the commit, from day.marked, never in the request', async () => {
    const c = await child(6, [6, 5, 4, 3, 2, 1]);
    await completeToday(c);
    expect(await awardedKeys(c.profileId)).toEqual([]); // the request awarded nothing

    await deliver();
    // No fruit medal for a streak any more: fruit is a tree stage (owner, 27 November 2026).
    expect(await awardedKeys(c.profileId)).toEqual(['streak_7']);

    const events = await stored((tx) => tx.outbox.findMany({ where: { type: 'medal.awarded' } }));
    expect(events.map((e) => (e.payload as { medal_key: string }).medal_key)).toEqual(['streak_7']);
  });

  it('awards a medal once, however many events arrive', async () => {
    const c = await child(6, [6, 5, 4, 3, 2, 1]);
    await completeToday(c);
    await deliver();
    // Another mark today: another day.marked event, the same medals.
    await http(app)
      .post(`/v1/profiles/${c.profileId}/days/${today}/marks`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), item: 'jesus_prayer', value: 3 })
      .expect(200);
    await deliver();
    expect(await awardedKeys(c.profileId)).toEqual(['streak_7']);
    await expect(
      stored((tx) => tx.outbox.count({ where: { type: 'medal.awarded' } })),
    ).resolves.toBe(1);
  });

  it('also judges at the nightly close (day.closed), where the tree grows', async () => {
    const days = Array.from({ length: 25 }, (_, i) => 25 - i);
    const c = await child(25, days);
    await deliver();
    // The tree grows only at the close: 25 complete days, none closed yet, is still a seed.
    expect(await awardedKeys(c.profileId)).not.toContain('tree_seedling');

    await app.get(NightlyClose).closeThrough(addDays(today, -1));
    await deliver();
    // 25 closed complete days: stage 9, the young tree (the medal's old 25 days).
    expect(await awardedKeys(c.profileId)).toEqual(['complete_10', 'streak_7', 'tree_seedling']);
  });

  it('lists earned medals with their date and locked ones with their condition', async () => {
    const c = await child(6, [6, 5, 4, 3, 2, 1]);
    await completeToday(c);
    await deliver();
    const res = await http(app)
      .get(`/v1/profiles/${c.profileId}/medals`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(res.body.earned).toEqual([
      { key: 'streak_7', category: 'streak', grade: 'bronze', awarded_on: today },
    ]);
    // The tree medals on the thirty stages (owner, 27 November 2026).
    for (const [key, category, grade, atLeast] of [
      ['tree_seedling', 'tree', 'silver', 9],
      ['tree_big', 'tree', 'gold', 16],
      ['fruit_1', 'fruits', 'bronze', 21],
      ['fruit_10', 'fruits', 'silver', 30],
    ] as const) {
      expect(res.body.locked).toContainEqual({
        key,
        category,
        grade,
        condition: { type: 'tree_stage', at_least: atLeast },
        // How far the profile is (a seed on stage 1).
        progress: { value: 1, goal: atLeast },
      });
    }
    expect(res.body.locked).toContainEqual({
      key: 'streak_30',
      category: 'streak',
      grade: 'silver',
      condition: { type: 'longest_streak', at_least: 30 },
      progress: { value: 7, goal: 30 },
    });
    expect(res.body.earned.length + res.body.locked.length).toBe(14);
  });

  it('never changes or takes back an award', async () => {
    const c = await child(6, [6, 5, 4, 3, 2, 1]);
    await completeToday(c);
    await deliver();
    await expect(
      stored((tx) => tx.medalAward.updateMany({ data: { awardedOn: dayToDate('2020-01-01') } })),
    ).rejects.toThrow(/never changed or taken back/);
    await expect(stored((tx) => tx.medalAward.deleteMany({}))).rejects.toThrow(
      /never changed or taken back/,
    );
  });
});
