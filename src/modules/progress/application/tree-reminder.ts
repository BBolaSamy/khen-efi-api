import { Injectable } from '@nestjs/common';
import { SystemWork } from '../../../platform/database/system-work';
import { CairoCron } from '../../../platform/jobs/cairo-cron';
import { JobRunner } from '../../../platform/jobs/job-runner';
import { cairoHour, cairoToday, Day } from '../../../platform/time/day';
import { ProgramsService } from '../../programs';
import { ProgressRepository } from '../infra/progress.repository';

export const TREE_REMINDER = 'tree-reminder';
const BATCH = 500;

/**
 * "Last day for your tree" (design section 13): profiles whose tree would be harmed tomorrow
 * and who have not completed today. Runs every hour; notifications delivers at the hour each
 * profile chose (20:00 by default), once a day.
 */
@Injectable()
export class TreeReminder {
  constructor(
    private readonly system: SystemWork,
    private readonly progress: ProgressRepository,
    private readonly programs: ProgramsService,
    private readonly jobs: JobRunner,
  ) {}

  @CairoCron('0 * * * *', TREE_REMINDER)
  async onSchedule(): Promise<void> {
    await this.jobs.run(TREE_REMINDER, async () => {
      await this.remind(new Date());
    });
  }

  /** Asks for a reminder for every profile at risk. Returns how many were asked. */
  async remind(now: Date): Promise<number> {
    const today: Day = cairoToday(now);
    const hour = cairoHour(now);
    let asked = 0;
    for (const tenantId of await this.system.tenantIds()) {
      let after: string | null = null;
      for (;;) {
        const batch: string[] = await this.system.forTenant(tenantId, async () => {
          const ids = await this.progress.treesAtRisk(today, after, BATCH);
          for (const profileId of ids) {
            await this.programs.requestNotification({
              profileId,
              kind: 'tree_reminder',
              template: 'tree_reminder',
              data: { day: today },
              dedupeKey: `tree_reminder:${today}`,
              atHour: hour,
            });
          }
          return ids;
        });
        asked += batch.length;
        if (batch.length < BATCH) break;
        after = batch[batch.length - 1] ?? after;
      }
    }
    return asked;
  }
}
