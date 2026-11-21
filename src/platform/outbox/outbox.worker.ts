import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { RequestContext } from '../context/request-context';
import { PrismaService } from '../database/prisma.service';
import { applyScope } from '../database/unit-of-work';
import { logger } from '../logging/logger';
import { captureError } from '../logging/sentry';
import { isLastAttempt, MAX_ATTEMPTS, retryDelaySeconds } from './backoff';
import { DeliveredEvent } from './event';
import { Outbox } from './outbox';

interface OutboxRow {
  id: bigint;
  tenant_id: string | null;
  type: string;
  payload: unknown;
  attempts: number;
  created_at: Date;
}

const DEFAULT_INTERVAL_MS = 5000;
const BATCH = 50;

/**
 * Delivers pending events every 5 seconds. Each event is claimed with FOR UPDATE SKIP LOCKED
 * and handled in its own transaction, in system mode for its tenant, so a second instance
 * never takes the same event and the handlers' writes commit together with "done".
 */
@Injectable()
export class OutboxWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.OUTBOX_WORKER === 'off') return;
    const interval = Number(process.env.OUTBOX_INTERVAL_MS ?? DEFAULT_INTERVAL_MS);
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One run of the worker; ticks never overlap. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.drain();
      await this.reportLag();
    } catch (error) {
      logger.error({ err: error }, 'outbox tick failed');
      captureError(error, { component: 'outbox' });
    } finally {
      this.running = false;
    }
  }

  /** Delivers up to `limit` due events. Returns how many were taken. */
  async drain(limit = BATCH): Promise<number> {
    let taken = 0;
    while (taken < limit && (await this.processOne())) taken += 1;
    return taken;
  }

  /** Age in seconds of the oldest pending event, and how many are pending. */
  async lag(): Promise<{ oldestPendingSeconds: number; pending: number }> {
    const [row] = await this.prisma.$queryRaw<{ age: number | null; pending: number }[]>`
      SELECT EXTRACT(EPOCH FROM now() - min(created_at))::float8 AS age, count(*)::int AS pending
        FROM outbox WHERE status = 'pending'`;
    return { oldestPendingSeconds: Math.round(row?.age ?? 0), pending: row?.pending ?? 0 };
  }

  private async reportLag(): Promise<void> {
    const lag = await this.lag();
    if (lag.pending > 0) {
      logger.info(
        {
          metric: 'outbox_lag',
          oldest_pending_seconds: lag.oldestPendingSeconds,
          pending: lag.pending,
        },
        'outbox lag',
      );
    }
  }

  /** Claims and handles one due event. False when nothing is due. */
  private async processOne(): Promise<boolean> {
    let claimed: OutboxRow | undefined;
    try {
      await this.prisma.$transaction(
        async (tx) => {
          [claimed] = await tx.$queryRaw<OutboxRow[]>`
            SELECT id, tenant_id, type, payload, attempts, created_at
              FROM outbox
             WHERE status = 'pending' AND next_attempt_at <= now()
             ORDER BY next_attempt_at, id
             LIMIT 1
               FOR UPDATE SKIP LOCKED`;
          if (!claimed) return;
          const row = claimed;
          await applyScope(tx, { tenantId: row.tenant_id ?? undefined }, true);
          const event: DeliveredEvent<unknown> = {
            id: row.id,
            type: row.type,
            tenantId: row.tenant_id,
            payload: row.payload,
            attempts: row.attempts,
            createdAt: row.created_at,
          };
          await RequestContext.run(
            { origin: 'outbox', scope: { tenantId: row.tenant_id ?? undefined }, tx },
            async () => {
              for (const { handler } of this.outbox.handlersFor(row.type)) await handler(event);
            },
          );
          await tx.$executeRaw`
            UPDATE outbox SET status = 'done', attempts = attempts + 1, processed_at = now(), last_error = NULL
             WHERE id = ${row.id}`;
        },
        { timeout: 60_000 },
      );
    } catch (error) {
      if (!claimed) throw error;
      await this.recordFailure(claimed, error);
    }
    return claimed !== undefined;
  }

  /** The handlers' work rolled back; schedule a retry, or give up after the last attempt. */
  private async recordFailure(row: OutboxRow, error: unknown): Promise<void> {
    const attempts = row.attempts + 1;
    const last = isLastAttempt(attempts, MAX_ATTEMPTS);
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    await this.prisma.$executeRaw`
      UPDATE outbox
         SET attempts = ${attempts},
             last_error = ${message.slice(0, 2000)},
             status = ${last ? 'failed' : 'pending'},
             next_attempt_at = now() + make_interval(secs => ${retryDelaySeconds(attempts)}),
             processed_at = ${last ? new Date() : null}
       WHERE id = ${row.id}`;
    const fields = { event_id: row.id.toString(), event_type: row.type, attempts };
    if (last) {
      logger.error({ ...fields, err: error }, 'outbox event failed for good');
      captureError(error, { component: 'outbox', event_type: row.type });
    } else {
      logger.warn({ ...fields, error: message }, 'outbox event failed, will retry');
    }
  }
}
