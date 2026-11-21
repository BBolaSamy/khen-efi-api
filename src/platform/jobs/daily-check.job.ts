import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { logger } from '../logging/logger';
import { CairoCron } from './cairo-cron';
import { JobRunner } from './job-runner';

export const DAILY_CHECK = 'daily-check';

/**
 * Sample job proving the wiring: at 03:00 Cairo time it reports outbox events that are
 * still pending or have failed. Real jobs (nightly close, reminders) come with their stories.
 */
@Injectable()
export class DailyCheckJob {
  constructor(
    private readonly jobs: JobRunner,
    private readonly prisma: PrismaService,
  ) {}

  @CairoCron('0 3 * * *', DAILY_CHECK)
  async run(): Promise<void> {
    await this.jobs.run(DAILY_CHECK, async () => {
      const rows = await this.prisma.$queryRaw<{ status: string; count: number }[]>`
        SELECT status, count(*)::int AS count FROM outbox
         WHERE status IN ('pending', 'failed') GROUP BY status`;
      const counts = Object.fromEntries(rows.map((r) => [r.status, r.count]));
      logger.info({ job: DAILY_CHECK, outbox: counts }, 'daily check');
    });
  }
}
