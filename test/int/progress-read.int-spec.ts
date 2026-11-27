import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { SystemWork } from '../../src/platform/database/system-work';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

describe('S-023 read progress', () => {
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

  async function childWithHistory(daysAgo: number[]) {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    await asSystem(owner, DEV_TENANT_ID, async (tx) => {
      const { programVersionId } = await tx.enrollment.findFirstOrThrow({ where: { profileId } });
      await tx.enrollment.updateMany({
        where: { profileId },
        data: { levelSince: dayToDate(addDays(today, -30)) },
      });
      await tx.dayLog.createMany({
        data: daysAgo.map((n) => ({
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

  it('returns streak, longest streak, level, part, complete days, days needed and the tree', async () => {
    const c = await childWithHistory([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    const res = await http(app)
      .get(`/v1/profiles/${c.profileId}/progress`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(res.body).toEqual({
      streak: 12,
      longest_streak: 12,
      level: 1,
      part: 1,
      complete_days: 12,
      days_needed: 120,
      streak_milestone: null,
      // Twelve complete days, none closed by the nightly close yet: the seed has not grown.
      tree: {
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
        planted_on: addDays(today, -12),
      },
    });
  });

  it("equals the progress block of today's day response", async () => {
    const c = await childWithHistory([5, 4, 2, 1]);
    const progress = await http(app)
      .get(`/v1/profiles/${c.profileId}/progress`)
      .set('Authorization', c.bearer)
      .expect(200);
    const day = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(progress.body).toEqual(day.body.progress);
  });

  it("answers 403 for another account's profile", async () => {
    const mine = await childWithHistory([]);
    const theirs = await childWithHistory([]);
    await http(app)
      .get(`/v1/profiles/${theirs.profileId}/progress`)
      .set('Authorization', mine.bearer)
      .expect(403);
  });
});
