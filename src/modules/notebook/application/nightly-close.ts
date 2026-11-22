import { Injectable } from '@nestjs/common';
import { SystemWork } from '../../../platform/database/system-work';
import { CairoCron } from '../../../platform/jobs/cairo-cron';
import { JobRunner } from '../../../platform/jobs/job-runner';
import { logger } from '../../../platform/logging/logger';
import { Day, dayToClose } from '../../../platform/time/day';
import { ProgramsService } from '../../programs';
import { NotebookService } from './notebook.service';

export const NIGHTLY_CLOSE = 'nightly-close';
const BATCH = 200;

export interface CloseReport {
  through: Day;
  profiles: number;
  daysClosed: number;
  promotions: number;
}

/**
 * The nightly close (design section 8, step 6): at 00:00 Cairo time, every enrolled profile
 * of every church closes all its days up to yesterday. Each batch is its own transaction and
 * each profile remembers its last closed day, so a run cut short is finished by the next one
 * and a second run (the repeated midnight hour when Egypt leaves summer time) changes nothing.
 */
@Injectable()
export class NightlyClose {
  constructor(
    private readonly system: SystemWork,
    private readonly programs: ProgramsService,
    private readonly notebook: NotebookService,
    private readonly jobs: JobRunner,
  ) {}

  /** Midnight in Cairo. The day to close is read from the clock, not from the schedule. */
  @CairoCron('0 0 * * *', NIGHTLY_CLOSE)
  async onSchedule(): Promise<void> {
    await this.jobs.run(NIGHTLY_CLOSE, async () => {
      const report = await this.closeThrough(dayToClose(new Date()));
      logger.info({ job: NIGHTLY_CLOSE, ...report }, 'nightly close finished');
    });
  }

  async closeThrough(through: Day, batchSize = BATCH): Promise<CloseReport> {
    const report: CloseReport = { through, profiles: 0, daysClosed: 0, promotions: 0 };
    for (const tenantId of await this.system.tenantIds()) {
      let after: string | null = null;
      for (;;) {
        const done: boolean = await this.system.forTenant(tenantId, async () => {
          const batch = await this.programs.enrolledProfileIds(after, batchSize);
          for (const profileId of batch) {
            const closed = await this.notebook.closeProfile(tenantId, profileId, through);
            report.profiles += 1;
            report.daysClosed += closed.closed.length;
            report.promotions += closed.promoted.length;
          }
          after = batch[batch.length - 1] ?? after;
          return batch.length < batchSize;
        });
        if (done) break;
      }
    }
    return report;
  }
}
