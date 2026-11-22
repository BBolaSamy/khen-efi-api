import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { ProgressService } from '../../src/modules/progress';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

describe('S-025 late marks', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  const yesterday = addDays(today, -1);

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
  const inSystem = <T>(fn: () => Promise<T>) => app.get(SystemWork).forTenant(DEV_TENANT_ID, fn);

  /** A child enrolled `enrolledDaysAgo` days ago, with complete days at the given offsets. */
  async function child(
    target: INestApplication,
    enrolledDaysAgo: number,
    completeDaysAgo: number[],
  ) {
    const me = await signedInAccount(target, owner);
    const profileId = randomUUID();
    await http(target)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    const enrolledOn = dayToDate(addDays(today, -enrolledDaysAgo));
    await stored(async (tx) => {
      const { programVersionId } = await tx.enrollment.findFirstOrThrow({ where: { profileId } });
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
    await inSystem(() => app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, profileId));
    return { ...me, profileId };
  }

  const mark = (
    target: INestApplication,
    c: { bearer: string; profileId: string },
    day: string,
    item: string,
    value: number,
  ) =>
    http(target)
      .post(`/v1/profiles/${c.profileId}/days/${day}/marks`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), item, value });

  async function completeDay(c: { bearer: string; profileId: string }, day: string) {
    let body: { progress: Record<string, unknown>; editable: boolean } | undefined;
    for (const [item, value] of Object.entries(COMPLETE)) {
      body = (await mark(app, c, day, item, value).expect(200)).body;
    }
    return body!;
  }

  it('accepts a mark on yesterday within 24 hours of its end, and refuses an older day', async () => {
    const c = await child(app, 3, []);
    const late = await mark(app, c, yesterday, 'bible', 1).expect(200);
    expect(late.body).toMatchObject({ day: yesterday, editable: true });

    const old = await mark(app, c, addDays(today, -2), 'bible', 1).expect(409);
    expect(old.body.error.code).toBe('conflict');
    const read = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${addDays(today, -2)}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(read.body.editable).toBe(false);
  });

  it('takes the window from the setting', async () => {
    const saved = process.env.LATE_MARK_GRACE_HOURS;
    process.env.LATE_MARK_GRACE_HOURS = '0';
    const strict = await createApp();
    await strict.init();
    try {
      const c = await child(strict, 2, []);
      await mark(strict, c, yesterday, 'bible', 1).expect(409);
      await mark(strict, c, today, 'bible', 1).expect(200);
    } finally {
      await strict.close();
      process.env.LATE_MARK_GRACE_HOURS = saved;
    }
  });

  it('recalculates closed days deterministically: the result equals a full rebuild', async () => {
    // Complete 6 to 2 days ago; yesterday missed and already closed by the nightly close.
    const c = await child(app, 6, [6, 5, 4, 3, 2]);
    await app.get(NightlyClose).closeThrough(yesterday);
    const before = await inSystem(() => app.get(ProgressService).stored(c.profileId));
    expect(before.tree.missedInRow).toBe(1);

    const body = await completeDay(c, yesterday);
    expect(body.progress).toMatchObject({ streak: 6, complete_days: 6 });
    expect((body.progress.tree as { thirsty: boolean }).thirsty).toBe(false);

    const kept = await inSystem(() => app.get(ProgressService).stored(c.profileId));
    expect(kept.tree).toMatchObject({ missedInRow: 0, completeDays: 6 });
    const rebuilt = await inSystem(() =>
      app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, c.profileId),
    );
    expect(rebuilt).toEqual(kept);
  });

  it('keeps medals already awarded when a late mark lowers the numbers', async () => {
    const c = await child(app, 7, [7, 6, 5, 4, 3, 2]);
    await completeDay(c, yesterday); // seven complete days in a row
    await app.get(OutboxWorker).drain(500);
    const awardedKeys = async () =>
      (await stored((tx) => tx.medalAward.findMany({ orderBy: { medalKey: 'asc' } }))).map(
        (a) => a.medalKey,
      );
    expect(await awardedKeys()).toEqual(['fruit_1', 'streak_7']);

    // Undo yesterday: the streak and the fruit are gone from progress, not the medals.
    for (const item of Object.keys(COMPLETE)) await mark(app, c, yesterday, item, 0).expect(200);
    await app.get(OutboxWorker).drain(500);
    const now = await inSystem(() => app.get(ProgressService).stored(c.profileId));
    expect(now.streak.longest).toBe(6);
    expect(now.tree.fruits).toBe(0);
    expect(await awardedKeys()).toEqual(['fruit_1', 'streak_7']);
  });
});
