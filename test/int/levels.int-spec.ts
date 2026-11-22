import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { ProgressService } from '../../src/modules/progress';
import { SystemWork } from '../../src/platform/database/system-work';
import { addDays, cairoToday, dateToDay, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };
const LEVELS = { count: 8, parts_per_level: 3, days_per_part: 120 };

describe('S-020 levels', () => {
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
  const system = <T>(fn: () => Promise<T>) => app.get(SystemWork).forTenant(DEV_TENANT_ID, fn);

  /** A child whose current part started `completeDays` days ago, each of them complete. */
  async function childWithCompleteDays(completeDays: number, position = { level: 1, part: 1 }) {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    const since = addDays(today, -completeDays);
    const { programVersionId } = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId } }),
    );
    await stored(async (tx) => {
      await tx.enrollment.updateMany({
        where: { profileId },
        data: { ...position, levelSince: dayToDate(since) },
      });
      await tx.dayLog.createMany({
        data: Array.from({ length: completeDays }, (_, i) => ({
          tenantId: DEV_TENANT_ID,
          profileId,
          day: dayToDate(addDays(since, i)),
          programVersionId,
          marks: COMPLETE,
          complete: true,
        })),
      });
    });
    await system(() => app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, profileId));
    return { ...me, profileId };
  }

  const promote = (profileId: string, closedDay = addDays(today, -1)) =>
    system(() =>
      app.get(ProgressService).promoteIfDue({
        tenantId: DEV_TENANT_ID,
        profileId,
        closedDay,
        levels: LEVELS,
      }),
    );

  const readDay = (c: { bearer: string; profileId: string }) =>
    http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today}`)
      .set('Authorization', c.bearer)
      .expect(200);

  it('the day response counts complete days toward the current part', async () => {
    const c = await childWithCompleteDays(47);
    const res = await readDay(c);
    expect(res.body.progress).toMatchObject({
      level: 1,
      part: 1,
      complete_days: 47,
      days_needed: 120,
    });
  });

  it('does not promote before the part is full', async () => {
    const c = await childWithCompleteDays(119);
    await expect(promote(c.profileId)).resolves.toBeNull();
    await expect(stored((tx) => tx.outbox.count({ where: { type: 'level.up' } }))).resolves.toBe(0);
  });

  it('moves to the next part at 120 complete days, from the next day, and emits level.up', async () => {
    const c = await childWithCompleteDays(120);
    const closedDay = addDays(today, -1);
    await expect(promote(c.profileId, closedDay)).resolves.toEqual({ level: 1, part: 2 });

    const enrollment = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId: c.profileId } }),
    );
    expect(enrollment).toMatchObject({ level: 1, part: 2 });
    expect(dateToDay(enrollment.levelSince)).toBe(today);

    const event = await stored((tx) => tx.outbox.findFirstOrThrow({ where: { type: 'level.up' } }));
    expect(event.payload).toEqual({
      profile_id: c.profileId,
      level: 1,
      part: 2,
      from_level: 1,
      from_part: 1,
    });

    const res = await readDay(c);
    expect(res.body.progress).toMatchObject({ level: 1, part: 2, complete_days: 0 });

    // A second promotion attempt finds an empty part.
    await expect(promote(c.profileId, closedDay)).resolves.toBeNull();
  });

  it('moves to the next level after the last part', async () => {
    const c = await childWithCompleteDays(120, { level: 1, part: 3 });
    await expect(promote(c.profileId)).resolves.toEqual({ level: 2, part: 1 });
  });

  it('a rebuild counts the part from level_since, as the counter did', async () => {
    const c = await childWithCompleteDays(120);
    await promote(c.profileId);
    // Today's complete day falls in the new part.
    for (const [item, value] of Object.entries(COMPLETE)) {
      await http(app)
        .post(`/v1/profiles/${c.profileId}/days/${today}/marks`)
        .set('Authorization', c.bearer)
        .send({ op_id: randomUUID(), item, value })
        .expect(200);
    }
    const kept = await system(() => app.get(ProgressService).stored(c.profileId));
    expect(kept.partCompleteDays).toBe(1);
    const rebuilt = await system(() =>
      app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, c.profileId),
    );
    expect(rebuilt).toEqual(kept);
  });
});
