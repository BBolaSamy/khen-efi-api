import { Injectable } from '@nestjs/common';
import { RequestContext } from '../context/request-context';
import { PrismaService } from '../database/prisma.service';
import { logger } from '../logging/logger';
import { captureError } from '../logging/sentry';
import { heartbeatEnvName } from './cairo-cron';

export type JobOutcome = 'done' | 'skipped' | 'failed';

export interface JobOptions {
  /** Longest the job may hold its lock. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30 * 60_000;
const HEARTBEAT_TIMEOUT_MS = 5000;

/**
 * Runs a scheduled job once across every instance of the service. The run holds a
 * transaction-scoped PostgreSQL advisory lock named after the job; an instance that cannot
 * take it skips the run. The job does its own work in its own units of work.
 */
@Injectable()
export class JobRunner {
  constructor(private readonly prisma: PrismaService) {}

  async run(
    name: string,
    work: () => Promise<void>,
    options: JobOptions = {},
  ): Promise<JobOutcome> {
    const started = Date.now();
    let outcome: JobOutcome = 'skipped';
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const [row] = await tx.$queryRaw<{ locked: boolean }[]>`
            SELECT pg_try_advisory_xact_lock(hashtext(${`core-job:${name}`})) AS locked`;
          if (!row?.locked) return;
          await RequestContext.run({ origin: 'job' }, work);
          outcome = 'done';
        },
        { timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS, maxWait: 10_000 },
      );
    } catch (error) {
      logger.error({ job: name, err: error }, 'job failed');
      captureError(error, { job: name });
      return 'failed';
    }

    if (outcome === 'skipped') {
      logger.info({ job: name }, 'job skipped: another instance holds the lock');
      return outcome;
    }
    logger.info({ job: name, duration_ms: Date.now() - started }, 'job done');
    await this.heartbeat(name);
    return outcome;
  }

  /** Tells the monitoring service the job ran. A failed heartbeat never fails the job. */
  private async heartbeat(name: string): Promise<void> {
    const url = process.env[heartbeatEnvName(name)];
    if (!url) return;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS) });
      if (!res.ok) logger.warn({ job: name, status: res.status }, 'heartbeat not accepted');
    } catch (error) {
      logger.warn({ job: name, error: (error as Error).message }, 'heartbeat failed');
    }
  }
}
