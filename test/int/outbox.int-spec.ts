import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { ConfigModule } from '../../src/platform/config/config.module';
import { DatabaseModule } from '../../src/platform/database/database.module';
import { Db } from '../../src/platform/database/db';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { defineEvent } from '../../src/platform/outbox/event';
import { Outbox } from '../../src/platform/outbox/outbox';
import { OutboxModule } from '../../src/platform/outbox/outbox.module';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { asSystem, ownerClient, resetDatabase } from './db';

const Counted = defineEvent<'test.counted', { n: number }>('test.counted');
const Flaky = defineEvent<'test.flaky', { n: number }>('test.flaky');

describe('S-007 outbox', () => {
  let owner: PrismaClient;
  let uow: UnitOfWork;
  let db: Db;
  let outbox: Outbox;
  let worker: OutboxWorker;
  let close: () => Promise<void>;
  let tenantId: string;
  const seen: number[] = [];
  let flakyFails = true;

  beforeAll(async () => {
    owner = ownerClient();
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, DatabaseModule, OutboxModule],
    }).compile();
    await moduleRef.init();
    uow = moduleRef.get(UnitOfWork);
    db = moduleRef.get(Db);
    outbox = moduleRef.get(Outbox);
    worker = moduleRef.get(OutboxWorker);
    close = () => moduleRef.close();

    outbox.on(Counted, 'test.record', async (event) => {
      // Handlers run in system mode for the event's tenant, inside the claiming transaction.
      const visible = await db.client.profile.count();
      if (visible !== 2) throw new Error(`expected 2 profiles in system mode, saw ${visible}`);
      await new Promise((r) => setTimeout(r, 20));
      seen.push(event.payload.n);
    });
    outbox.on(Flaky, 'test.flaky', () => {
      if (flakyFails) return Promise.reject(new Error('downstream unavailable'));
      return Promise.resolve();
    });
  });

  beforeEach(async () => {
    seen.length = 0;
    flakyFails = true;
    await resetDatabase(owner);
    tenantId = (await owner.tenant.create({ data: { name: 'كنيسة' } })).id;
    await asSystem(owner, tenantId, async (tx) => {
      await tx.profile.create({ data: { tenantId, displayName: 'تادرس' } });
      await tx.profile.create({ data: { tenantId, displayName: 'فيرونيكا' } });
    });
  });

  afterAll(async () => {
    await close();
    await owner.$disconnect();
  });

  const publishInUnit = (event: typeof Counted, n: number) =>
    uow.run({ tenantId }, () => outbox.publish(event, { n }));

  it('stores an event when the transaction commits', async () => {
    await publishInUnit(Counted, 1);
    const rows = await owner.outbox.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'test.counted',
      payload: { n: 1 },
      status: 'pending',
      tenantId,
    });
  });

  it('stores nothing when the transaction rolls back', async () => {
    await expect(
      uow.run({ tenantId }, async () => {
        await outbox.publish(Counted, { n: 1 });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    await expect(owner.outbox.count()).resolves.toBe(0);
  });

  it('refuses to publish outside a transaction', async () => {
    await expect(outbox.publish(Counted, { n: 1 })).rejects.toThrow(/No unit of work/);
  });

  it('delivers pending events to their handlers and marks them done', async () => {
    await publishInUnit(Counted, 1);
    await publishInUnit(Counted, 2);
    await expect(worker.drain()).resolves.toBe(2);
    expect(seen).toEqual([1, 2]);
    const rows = await owner.outbox.findMany({ orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.status, r.attempts])).toEqual([
      ['done', 1],
      ['done', 1],
    ]);
    expect(rows.every((r) => r.processedAt !== null)).toBe(true);
  });

  it('two workers draining at once deliver each event exactly once (SKIP LOCKED)', async () => {
    for (let n = 1; n <= 10; n++) await publishInUnit(Counted, n);
    const [a, b] = await Promise.all([worker.drain(), worker.drain()]);
    expect(a + b).toBe(10);
    expect([...seen].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('retries a failing handler with backoff without blocking other events', async () => {
    await uow.run({ tenantId }, () => outbox.publish(Flaky, { n: 1 }));
    await publishInUnit(Counted, 2);
    await worker.drain();

    expect(seen).toEqual([2]);
    const flaky = await owner.outbox.findFirstOrThrow({ where: { type: 'test.flaky' } });
    expect(flaky).toMatchObject({ status: 'pending', attempts: 1 });
    expect(flaky.lastError).toContain('downstream unavailable');
    expect(flaky.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // Not due yet: a second drain leaves it alone.
    await expect(worker.drain()).resolves.toBe(0);

    // Due again and the downstream is back: delivered.
    flakyFails = false;
    await owner.outbox.update({ where: { id: flaky.id }, data: { nextAttemptAt: new Date(0) } });
    await worker.drain();
    await expect(
      owner.outbox.findUniqueOrThrow({ where: { id: flaky.id } }),
    ).resolves.toMatchObject({
      status: 'done',
      attempts: 2,
    });
  });

  it('marks the event failed after the last attempt', async () => {
    await uow.run({ tenantId }, () => outbox.publish(Flaky, { n: 1 }));
    await owner.outbox.updateMany({ data: { attempts: 7 } });
    await worker.drain();
    const row = await owner.outbox.findFirstOrThrow();
    expect(row).toMatchObject({ status: 'failed', attempts: 8 });
    expect(row.processedAt).not.toBeNull();
  });

  it('reports the age of the oldest pending event', async () => {
    await publishInUnit(Counted, 1);
    await owner.$executeRaw`UPDATE outbox SET created_at = now() - interval '90 seconds'`;
    const lag = await worker.lag();
    expect(lag.pending).toBe(1);
    expect(lag.oldestPendingSeconds).toBeGreaterThanOrEqual(89);
  });
});
