import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { cairoToday, Day, isDay } from '../../../shared/day';
import { ProgramsService } from '../../programs';
import { DayItem, dayItems, dayKind, isEditable } from '../domain/day';
import { DayLogRepository } from '../infra/day-log.repository';

export interface ProgressBlock {
  streak: number;
  longestStreak: number;
  level: number;
  part: number;
  completeDays: number;
  daysNeeded: number;
}

/** Everything the notebook screen needs for one day (design section 11). */
export interface DayView {
  day: Day;
  editable: boolean;
  items: DayItem[];
  complete: boolean;
  progress: ProgressBlock;
}

/** The daily notebook. Runs in the request's unit of work, scoped to one profile. */
@Injectable()
export class NotebookService {
  constructor(
    private readonly days: DayLogRepository,
    private readonly programs: ProgramsService,
  ) {}

  async readDay(profileId: string, day: string, now = new Date()): Promise<DayView> {
    const today = cairoToday(now);
    this.assertReadable(day, today);

    const enrollment = await this.programs.currentEnrollment(profileId);
    const log = await this.days.find(profileId, day);
    // A day already written keeps the version that was in force then.
    const version = log
      ? await this.programs.versionById(log.programVersionId)
      : enrollment.version;

    return {
      day,
      editable: isEditable(day, today),
      items: dayItems(version.definition.items, log?.marks ?? {}),
      complete: log?.complete ?? false,
      progress: {
        // Streak and complete days are filled by the progress module (S-016).
        streak: 0,
        longestStreak: 0,
        level: enrollment.level,
        part: enrollment.part,
        completeDays: 0,
        daysNeeded: enrollment.version.definition.levels.days_per_part,
      },
    };
  }

  private assertReadable(day: string, today: Day): void {
    if (!isDay(day)) {
      throw new CoreError('validation_failed', 'day must be a date written YYYY-MM-DD', {
        fields: [{ field: 'day', problems: ['day must be a real date, YYYY-MM-DD'] }],
      });
    }
    if (dayKind(day, today) === 'future') {
      throw new CoreError('validation_failed', 'A future day cannot be opened', {
        fields: [{ field: 'day', problems: [`day is after today (${today}) in Cairo`] }],
      });
    }
  }
}
