import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID, ProfileLinked } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { ProgramsService } from '../../src/modules/programs';
import { LevelUp } from '../../src/modules/progress';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { SystemWork } from '../../src/platform/database/system-work';
import { Outbox } from '../../src/platform/outbox/outbox';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

describe('S-043 notifications for level, medal and link', () => {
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
  /** Delivers until nothing is left: medals lead to notifications, which lead to pushes. */
  const deliverAll = async () => {
    for (let i = 0; i < 5; i++) await app.get(OutboxWorker).drain(500);
  };
  const inbox = (profileId: string, kind: string) =>
    stored((tx) => tx.inboxItem.findMany({ where: { profileId, kind } }));

  async function child(completeDaysAgo: number[] = []) {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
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

  const publish = (profileId: string, fn: (outbox: Outbox) => Promise<void>) =>
    app.get(UnitOfWork).run({ tenantId: DEV_TENANT_ID, profileId }, () => fn(app.get(Outbox)));

  it('notifies a new level from level.up', async () => {
    const c = await child();
    await publish(c.profileId, (o) =>
      o.publish(LevelUp, {
        profile_id: c.profileId,
        level: 2,
        part: 1,
        from_level: 1,
        from_part: 3,
      }),
    );
    await deliverAll();
    const items = await inbox(c.profileId, 'level_up');
    expect(items).toHaveLength(1);
    expect(items[0]?.body).toBe('مينا، مبروك! وصلت المستوى 2، الجزء 1');
  });

  it('groups the medals of one day into one notification with one push', async () => {
    const c = await child([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    await completeToday(c); // ten in a row: streak_7 and complete_10 the same day
    await deliverAll();
    const items = await inbox(c.profileId, 'medal');
    expect(items).toHaveLength(1);
    expect(items[0]?.body).toBe('مينا، مبروك! كسبت 2 ميداليات جديدة النهارده');
    expect((items[0]?.data as { medal_keys: string }).medal_keys.split(',').sort()).toEqual([
      'complete_10',
      'streak_7',
    ]);
    await expect(
      stored((tx) => tx.outbox.count({ where: { type: 'notification.push' } })),
    ).resolves.toBe(1);
  });

  it('notifies a link from profile.linked', async () => {
    const c = await child();
    await publish(c.profileId, (o) =>
      o.publish(ProfileLinked, {
        profile_id: c.profileId,
        person_ref: 'p-1',
        account_id: c.accountId,
      }),
    );
    await deliverAll();
    expect(await inbox(c.profileId, 'link')).toHaveLength(1);
  });

  it('a failing handler is retried later and never blocks the mark that caused it', async () => {
    const c = await child([6, 5, 4, 3, 2, 1]);
    const compose = jest
      .spyOn(ProgramsService.prototype, 'compose')
      .mockRejectedValueOnce(new Error('template store unavailable'));
    try {
      await completeToday(c); // the marks succeed whatever happens after the commit
      await deliverAll();
    } finally {
      compose.mockRestore();
    }
    const failed = await stored((tx) =>
      tx.outbox.findMany({ where: { status: 'pending', attempts: { gt: 0 } } }),
    );
    expect(failed).toHaveLength(1);

    // The retry comes due and succeeds.
    await stored((tx) => tx.outbox.updateMany({ data: { nextAttemptAt: new Date(0) } }));
    await deliverAll();
    expect(await inbox(c.profileId, 'medal')).toHaveLength(1);
  });
});
