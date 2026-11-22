import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { ProgressService } from '../../src/modules/progress';
import { SystemWork } from '../../src/platform/database/system-work';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-016 streak', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = () => cairoToday();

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

  /** Days written before today (as if marked earlier), then progress rebuilt from them. */
  async function history(profileId: string, daysAgo: number[]) {
    const enrollment = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId }, orderBy: { startedAt: 'desc' } }),
    );
    await stored((tx) =>
      tx.dayLog.createMany({
        data: daysAgo.map((n) => ({
          tenantId: DEV_TENANT_ID,
          profileId,
          day: dayToDate(addDays(today(), -n)),
          programVersionId: enrollment.programVersionId,
          marks: { bible: 1 },
        })),
      }),
    );
    await rebuild(profileId);
  }

  const mark = (c: { bearer: string; profileId: string }, item: string, value: number) =>
    http(app)
      .post(`/v1/profiles/${c.profileId}/days/${today()}/marks`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), item, value })
      .expect(200);

  it('starts at 1 on the first day and the day response carries it', async () => {
    const c = await child();
    const res = await mark(c, 'bible', 1);
    expect(res.body.progress).toMatchObject({
      streak: 1,
      longest_streak: 1,
      streak_milestone: null,
    });
    const read = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today()}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(read.body.progress.streak).toBe(1);
  });

  it('grows with consecutive days and counts complete days', async () => {
    const c = await child();
    await history(c.profileId, [2, 1]);
    const res = await mark(c, 'prayer_prime', 1);
    expect(res.body.progress).toMatchObject({ streak: 3, longest_streak: 3 });
    await mark(c, 'prayer_compline', 1);
    const complete = await mark(c, 'bible', 2);
    expect(complete.body).toMatchObject({ complete: true, progress: { complete_days: 1 } });
  });

  it('starts again after a missed day, keeping the longest', async () => {
    const c = await child();
    await history(c.profileId, [4, 3, 2]);
    const res = await mark(c, 'bible', 1);
    expect(res.body.progress).toMatchObject({ streak: 1, longest_streak: 3 });
  });

  it('shows the streak as still alive when only yesterday is marked', async () => {
    const c = await child();
    await history(c.profileId, [2, 1]);
    const read = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today()}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(read.body.progress.streak).toBe(2);
  });

  it('says when a milestone is reached, once', async () => {
    const c = await child();
    await history(c.profileId, [4, 3, 2, 1]);
    const fifth = await mark(c, 'bible', 1);
    expect(fifth.body.progress).toMatchObject({ streak: 5, streak_milestone: 5 });
    const again = await mark(c, 'prayer_prime', 1);
    expect(again.body.progress.streak_milestone).toBeNull();
  });

  it('takes the milestones from the program version, not from code', async () => {
    const c = await child();
    const enrollment = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({
        where: { profileId: c.profileId },
        include: { programVersion: true },
      }),
    );
    const v1 = enrollment.programVersion;
    const definition = v1.definition as { streak: object };
    const v2 = await owner.programVersion.create({
      data: {
        programId: v1.programId,
        version: 100, // a test-only version, removed at the end
        definition: {
          ...(v1.definition as object),
          streak: { ...definition.streak, milestones: { first: [2], every: 3 } },
        },
      },
    });
    try {
      await stored((tx) =>
        tx.enrollment.create({
          data: {
            tenantId: DEV_TENANT_ID,
            profileId: c.profileId,
            programVersionId: v2.id,
            levelSince: dayToDate(today()),
            startedAt: new Date(Date.now() + 1000),
          },
        }),
      );
      await history(c.profileId, [1]);
      const res = await mark(c, 'bible', 1);
      expect(res.body.progress).toMatchObject({ streak: 2, streak_milestone: 2 });
    } finally {
      // Versions are immutable at runtime; the test removes its own as the table owner.
      await resetDatabase(owner);
      await owner.$executeRaw`ALTER TABLE program_version DISABLE TRIGGER program_version_immutable`;
      await owner.programVersion.delete({ where: { id: v2.id } });
      await owner.$executeRaw`ALTER TABLE program_version ENABLE TRIGGER program_version_immutable`;
    }
  });

  it('rebuilds from day_log to exactly what the marks stored', async () => {
    const c = await child();
    await history(c.profileId, [9, 8, 6, 5, 4, 2, 1]);
    await mark(c, 'bible', 2);
    await mark(c, 'prayer_prime', 1);
    await mark(c, 'prayer_compline', 1); // completes today
    await mark(c, 'bible', 0); // still counted through prayer_prime, no longer complete
    const kept = await app
      .get(SystemWork)
      .forTenant(DEV_TENANT_ID, () => app.get(ProgressService).stored(c.profileId));
    const rebuilt = await rebuild(c.profileId);
    expect(rebuilt).toEqual(kept);
    expect(kept.streak).toMatchObject({ current: 3, longest: 3, completeDays: 0 });
  });
});
