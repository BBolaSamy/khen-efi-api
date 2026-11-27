import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { ProgressService } from '../../src/modules/progress';
import { SystemWork } from '../../src/platform/database/system-work';
import { addDays, cairoDayStart, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };
const HOUR = 3_600_000;

/** The owner's tree rules of 27 November 2026: thirty stages, fifteen thirst levels. */
describe('the tree (owner, 27 November 2026)', () => {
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

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, DEV_TENANT_ID, fn);

  const rebuild = (profileId: string) =>
    app
      .get(SystemWork)
      .forTenant(DEV_TENANT_ID, () =>
        app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, profileId),
      );

  const closeThrough = (day: string) => app.get(NightlyClose).closeThrough(day);

  /** Complete days before today, enrolled since the oldest, then progress rebuilt. */
  async function completeHistory(profileId: string, daysAgo: number[]) {
    const oldest = dayToDate(addDays(today, -Math.max(...daysAgo)));
    const { programVersionId } = await stored(async (tx) => {
      await tx.enrollment.updateMany({
        where: { profileId },
        data: { levelSince: oldest, startedAt: oldest },
      });
      return tx.enrollment.findFirstOrThrow({ where: { profileId } });
    });
    await stored((tx) =>
      tx.dayLog.createMany({
        data: daysAgo.map((n) => ({
          tenantId: DEV_TENANT_ID,
          profileId,
          day: dayToDate(addDays(today, -n)),
          programVersionId,
          marks: COMPLETE,
          complete: true,
        })),
      }),
    );
    await rebuild(profileId);
  }

  type Tree = Record<string, unknown> & { thirst: Record<string, unknown> };

  /** Marks today's three core items; the last one completes the day. */
  async function completeToday(c: { bearer: string; profileId: string }): Promise<Tree> {
    let body: { progress: { tree: Tree } } | undefined;
    for (const [item, value] of Object.entries(COMPLETE)) {
      const res = await http(app)
        .post(`/v1/profiles/${c.profileId}/days/${today}/marks`)
        .set('Authorization', c.bearer)
        .send({ op_id: randomUUID(), item, value })
        .expect(200);
      body = res.body;
    }
    return body!.progress.tree;
  }

  async function readTree(c: { bearer: string; profileId: string }): Promise<Tree> {
    const res = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today}`)
      .set('Authorization', c.bearer)
      .expect(200);
    return res.body.progress.tree as Tree;
  }

  it('has no tree until the first complete day plants a seed, on stage 1 at once', async () => {
    const c = await child();
    expect(await readTree(c)).toMatchObject({
      stage: 0,
      shape: null,
      planted_on: null,
      thirst: { level: 0, state: 'none' },
    });

    expect(await completeToday(c)).toEqual({
      stage: 1,
      shape: 'seed',
      shape_part: 1,
      shape_parts: 2,
      endures_days: 7,
      days_on_tree: 0,
      next_stage_from: 2,
      thirst: { level: 1, state: 'watered', hours: 0, since: null, dies_at: null },
      thirsty: false,
      fruits: 0,
      branches: 0,
      dead: false,
      planted_on: today,
    });
  });

  it('grows only when a day closes at midnight, never at the mark', async () => {
    const c = await child();
    await completeHistory(c.profileId, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
    // Nine complete days, none closed yet: still a seed.
    expect(await readTree(c)).toMatchObject({ stage: 1, days_on_tree: 0 });

    await closeThrough(addDays(today, -1));
    expect(await readTree(c)).toMatchObject({
      stage: 5,
      shape: 'sprout',
      shape_part: 3,
      days_on_tree: 9,
      next_stage_from: 10,
    });

    // The tenth complete day does not grow it until it closes.
    expect(await completeToday(c)).toMatchObject({ stage: 5, days_on_tree: 9 });
    await closeThrough(today);
    expect(await readTree(c)).toMatchObject({
      stage: 6,
      shape: 'seedling',
      shape_part: 1,
      shape_parts: 3,
      endures_days: 6,
      days_on_tree: 10,
      next_stage_from: 14,
    });
  });

  it('counts thirst by the hour from the midnight that closed a missed day', async () => {
    const c = await child();
    await completeHistory(c.profileId, [3, 2]);
    await closeThrough(addDays(today, -1)); // yesterday was missed

    const before = Date.now();
    const tree = await readTree(c);
    const after = Date.now();
    const since = cairoDayStart(today);
    const hoursAt = (t: number) => Math.floor((t - since.getTime()) / HOUR);
    expect(tree).toMatchObject({ stage: 2, endures_days: 7, thirsty: true, dead: false });
    expect(tree.thirst.since).toBe(since.toISOString());
    expect(tree.thirst.dies_at).toBe(new Date(since.getTime() + 7 * 24 * HOUR).toISOString());
    expect(tree.thirst.hours).toBeGreaterThanOrEqual(hoursAt(before));
    expect(tree.thirst.hours).toBeLessThanOrEqual(hoursAt(after));
    // Within the first 24 hours: thirsty, level floor(hours / 168 x 14) + 1.
    expect(tree.thirst.state).toBe('thirsty');
    expect(tree.thirst.level).toBe(Math.floor((tree.thirst.hours as number) / 12) + 1);

    // A complete day waters it at once.
    expect(await completeToday(c)).toMatchObject({
      thirsty: false,
      thirst: { level: 1, state: 'watered', hours: 0, since: null, dies_at: null },
    });
  });

  it('names its last day by time, dies when its days without water run out, and replants', async () => {
    const c = await child();
    await completeHistory(c.profileId, [8]);
    // Seven missed days closed (-7 to -1): thirst started 6 days ago, today is its last day.
    await closeThrough(addDays(today, -1));
    expect(await readTree(c)).toMatchObject({
      dead: false,
      thirsty: true,
      thirst: { state: 'last_day' },
    });

    const c2 = await child();
    await completeHistory(c2.profileId, [9]);
    // Eight missed days closed: its 7 days without water have passed. Dead.
    await closeThrough(addDays(today, -1));
    expect(await readTree(c2)).toMatchObject({
      dead: true,
      thirsty: false,
      thirst: { level: 15, state: 'dead' },
    });
    expect(await completeToday(c2)).toMatchObject({
      stage: 1,
      shape: 'seed',
      dead: false,
      planted_on: today,
      thirst: { state: 'watered' },
    });
  });

  it('rebuilds to exactly the tree the marks and closes stored', async () => {
    const c = await child();
    await completeHistory(c.profileId, [12, 11, 10, 9, 8, 7, 6, 4, 3, 2, 1]);
    await closeThrough(addDays(today, -1));
    await completeToday(c);
    const kept = await app
      .get(SystemWork)
      .forTenant(DEV_TENANT_ID, () => app.get(ProgressService).stored(c.profileId));
    const rebuilt = await rebuild(c.profileId);
    expect(rebuilt).toEqual(kept);
    expect(kept.tree).toMatchObject({
      completeDays: 12,
      stageDays: 11,
      stage: 6,
      fruits: 0,
      branches: 0,
    });
  });
});
