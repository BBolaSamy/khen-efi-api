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

const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

describe('S-019 the tree', () => {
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

  /** Complete days before today, then progress rebuilt from them. */
  async function completeHistory(profileId: string, daysAgo: number[]) {
    const { programVersionId } = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId } }),
    );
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

  /** Marks today's three core items; the last one completes the day. */
  async function completeToday(c: { bearer: string; profileId: string }) {
    let body: { progress: { tree: Record<string, unknown> } } | undefined;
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

  it('has no tree until the first complete day plants one, in the mark transaction', async () => {
    const c = await child();
    const before = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(before.body.progress.tree).toMatchObject({ stage: 0, planted_on: null });

    const tree = await completeToday(c);
    expect(tree).toEqual({
      stage: 1,
      thirsty: false,
      fruits: 0,
      branches: 0,
      dead: false,
      planted_on: today,
    });
  });

  it('gives a fruit on the seventh complete day in a row', async () => {
    const c = await child();
    await completeHistory(c.profileId, [6, 5, 4, 3, 2, 1]);
    expect(await completeToday(c)).toMatchObject({ fruits: 1, stage: 1 });
  });

  it('reaches the next stage at its threshold (10 complete days)', async () => {
    const c = await child();
    await completeHistory(c.profileId, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(await completeToday(c)).toMatchObject({ stage: 2 });
  });

  it('is thirsty when yesterday was missed, and not once today is complete', async () => {
    const c = await child();
    await completeHistory(c.profileId, [3, 2]);
    const read = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(read.body.progress.tree).toMatchObject({ stage: 1, thirsty: true });
    expect(await completeToday(c)).toMatchObject({ thirsty: false });
  });

  it('rebuilds to exactly the tree the marks stored', async () => {
    const c = await child();
    await completeHistory(c.profileId, [12, 11, 10, 9, 8, 7, 6, 4, 3, 2, 1]);
    await completeToday(c);
    const kept = await app
      .get(SystemWork)
      .forTenant(DEV_TENANT_ID, () => app.get(ProgressService).stored(c.profileId));
    const rebuilt = await rebuild(c.profileId);
    expect(rebuilt).toEqual(kept);
    expect(kept.tree).toMatchObject({ completeDays: 12, fruits: 1, run: 5 });
  });
});
