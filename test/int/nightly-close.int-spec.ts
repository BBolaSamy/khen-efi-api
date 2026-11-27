import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { ProgressService } from '../../src/modules/progress';
import { SystemWork } from '../../src/platform/database/system-work';
import { addDays, cairoToday, dateToDay, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

describe('S-021 nightly close', () => {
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
  const progressOf = (profileId: string) =>
    inSystem(() => app.get(ProgressService).stored(profileId));
  const closeThrough = (through = yesterday, batch?: number) =>
    app.get(NightlyClose).closeThrough(through, batch);
  const closedEvents = async (profileId?: string) => {
    const rows = await stored((tx) =>
      tx.outbox.findMany({ where: { type: 'day.closed' }, orderBy: { id: 'asc' } }),
    );
    const payloads = rows.map(
      (r) => r.payload as { profile_id: string; day: string; complete: boolean },
    );
    return payloads.filter((p) => !profileId || p.profile_id === profileId);
  };

  /** A child enrolled `enrolledDaysAgo` days ago, with complete days at the given offsets. */
  async function child(enrolledDaysAgo: number, completeDaysAgo: number[]) {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    const enrolledOn = addDays(today, -enrolledDaysAgo);
    const { programVersionId } = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId } }),
    );
    await stored(async (tx) => {
      await tx.enrollment.updateMany({
        where: { profileId },
        data: { levelSince: dayToDate(enrolledOn), startedAt: dayToDate(enrolledOn) },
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

  it('closes every day from the enrollment to yesterday, once, with day.closed for each', async () => {
    const c = await child(5, [5, 4]);
    const report = await closeThrough();
    expect(report).toMatchObject({ through: yesterday, profiles: 1, daysClosed: 5 });
    expect((await progressOf(c.profileId)).closedThrough).toBe(yesterday);
    const events = await closedEvents(c.profileId);
    expect(events.map((e) => e.day)).toEqual([5, 4, 3, 2, 1].map((n) => addDays(today, -n)));
    expect(events.map((e) => e.complete)).toEqual([true, true, false, false, false]);
  });

  it('running it twice changes nothing', async () => {
    await child(3, [3]);
    await closeThrough();
    const again = await closeThrough();
    expect(again.daysClosed).toBe(0);
    expect(await closedEvents()).toHaveLength(3);
  });

  it('applies the end-of-day tree rules: thirst counts, and a 7-day tree dies at its 8th missed day', async () => {
    const thirsty = await child(5, [5, 4]);
    const dying = await child(10, [10, 9]);
    await closeThrough();
    expect((await progressOf(thirsty.profileId)).tree).toMatchObject({
      missedInRow: 3,
      dead: false,
    });
    // Thirst started at the close of the first missed day; 7 days later (the close of the 8th
    // missed day) its days without water ran out. A dead tree stops counting.
    expect((await progressOf(dying.profileId)).tree).toMatchObject({ missedInRow: 8, dead: true });

    const day = await http(app)
      .get(`/v1/profiles/${dying.profileId}/days/${today}`)
      .set('Authorization', dying.bearer)
      .expect(200);
    expect(day.body.progress.tree).toMatchObject({ dead: true, thirsty: false });
  });

  it('promotes the level at the close of the 120th complete day of the part', async () => {
    const offsets = Array.from({ length: 120 }, (_, i) => 120 - i); // 120 days ago .. yesterday
    const c = await child(120, offsets);
    const report = await closeThrough();
    expect(report.promotions).toBe(1);
    const enrollment = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId: c.profileId } }),
    );
    expect(enrollment).toMatchObject({ level: 1, part: 2 });
    expect(dateToDay(enrollment.levelSince)).toBe(today);
    await expect(stored((tx) => tx.outbox.count({ where: { type: 'level.up' } }))).resolves.toBe(1);
  });

  it('a run cut short is finished by the next run, and no day closes twice', async () => {
    const children = [await child(2, [2]), await child(2, [1]), await child(2, [])];
    const real = NotebookService.prototype.closeProfile;
    let calls = 0;
    const spy = jest.spyOn(NotebookService.prototype, 'closeProfile').mockImplementation(function (
      this: NotebookService,
      ...args
    ) {
      calls += 1;
      if (calls === 2) return Promise.reject(new Error('service restarted'));
      return real.apply(this, args);
    });
    try {
      await expect(closeThrough(yesterday, 1)).rejects.toThrow('service restarted');
    } finally {
      spy.mockRestore();
    }

    const report = await closeThrough(yesterday, 1);
    expect(report.daysClosed).toBe(4); // two profiles were left, two days each
    for (const c of children) {
      expect(await closedEvents(c.profileId)).toHaveLength(2);
    }
  });

  it('after a close, a rebuild gives the same tree', async () => {
    const c = await child(12, [12, 11, 10, 2, 1]);
    await closeThrough();
    const kept = await progressOf(c.profileId);
    const rebuilt = await inSystem(() =>
      app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, c.profileId),
    );
    expect(rebuilt).toEqual(kept);
  });
});
