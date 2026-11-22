import { Injectable } from '@nestjs/common';
import { SystemWork } from '../../../platform/database/system-work';
import { CairoCron } from '../../../platform/jobs/cairo-cron';
import { JobRunner } from '../../../platform/jobs/job-runner';
import { cairoHour, cairoToday } from '../../../platform/time/day';
import { ProgramsService } from '../../programs';
import { sundayRemindersDue } from '../domain/sacraments';
import { weekdayOf } from '../domain/rule';
import { SacramentRepository } from '../infra/sacrament.repository';

export const SUNDAY_REMINDERS = 'sunday-reminders';
const BATCH = 500;

/**
 * The Sunday reminders to the makhdoum (design section 8): communion after a week without
 * one, confession on the first Sunday after a month without one. Dates from Church Admin
 * count the same. Every hour on Sunday; delivered at the hour the profile chose (12:00).
 */
@Injectable()
export class SundayReminders {
  constructor(
    private readonly system: SystemWork,
    private readonly programs: ProgramsService,
    private readonly sacraments: SacramentRepository,
    private readonly jobs: JobRunner,
  ) {}

  @CairoCron('0 * * * 0', SUNDAY_REMINDERS)
  async onSchedule(): Promise<void> {
    await this.jobs.run(SUNDAY_REMINDERS, async () => {
      await this.remind(new Date());
    });
  }

  /** Returns how many reminders were asked for. Nothing on a day that is not Sunday. */
  async remind(now: Date): Promise<number> {
    const sunday = cairoToday(now);
    if (weekdayOf(sunday) !== 0) return 0;
    const hour = cairoHour(now);
    let asked = 0;
    for (const tenantId of await this.system.tenantIds()) {
      let after: string | null = null;
      for (;;) {
        const batch: string[] = await this.system.forTenant(tenantId, async () => {
          const ids = await this.programs.enrolledProfileIds(after, BATCH);
          for (const profileId of ids) {
            const { version } = await this.programs.currentEnrollment(profileId);
            const due = sundayRemindersDue(
              sunday,
              await this.sacraments.dates(profileId),
              version.definition.reminders,
            );
            for (const kind of due) {
              await this.programs.requestNotification({
                profileId,
                kind: `${kind}_reminder`,
                template: `${kind}_reminder`,
                data: { day: sunday },
                dedupeKey: `${kind}_reminder:${sunday}`,
                atHour: hour,
              });
              asked += 1;
            }
          }
          return ids;
        });
        if (batch.length < BATCH) break;
        after = batch[batch.length - 1] ?? after;
      }
    }
    return asked;
  }
}
