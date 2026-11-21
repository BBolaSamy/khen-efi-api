import { Injectable } from '@nestjs/common';
import { Outbox } from '../../../platform/outbox/outbox';
import { CoreError } from '../../../platform/errors/core-error';
import { cairoToday, Day, isDay } from '../../../shared/day';
import { CurrentEnrollment, ProgramsService, ProgramVersion } from '../../programs';
import { applyMark, DayItem, dayItems, dayKind, isEditable, Marks } from '../domain/day';
import { DayMarked } from '../events';
import { DayLogRepository } from '../infra/day-log.repository';
import { MarkEventRepository } from '../infra/mark-event.repository';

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

export interface MarkInput {
  opId: string;
  item: string;
  value: number;
}

/** The daily notebook. Runs in the request's unit of work, scoped to one profile. */
@Injectable()
export class NotebookService {
  constructor(
    private readonly days: DayLogRepository,
    private readonly marks: MarkEventRepository,
    private readonly programs: ProgramsService,
    private readonly outbox: Outbox,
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
    return this.view(day, today, version, log?.marks ?? {}, log?.complete ?? false, enrollment);
  }

  /**
   * Marks one item of one day. The day_log row, the mark_event and the day.marked event are
   * written in one transaction. The same op_id again returns the first answer unchanged.
   */
  async mark(
    profileId: string,
    tenantId: string,
    day: string,
    input: MarkInput,
    now = new Date(),
  ): Promise<DayView> {
    const replay = await this.marks.responseFor(profileId, input.opId);
    if (replay) return replay as DayView;

    const today = cairoToday(now);
    this.assertReadable(day, today);
    if (!isEditable(day, today))
      throw new CoreError('conflict', 'This day can no longer be marked');

    const enrollment = await this.programs.currentEnrollment(profileId);
    const log = await this.days.lockOrCreate({
      tenantId,
      profileId,
      day,
      programVersionId: enrollment.version.id,
    });
    // A concurrent request with the same op_id may have committed while we waited for the lock.
    const raced = await this.marks.responseFor(profileId, input.opId);
    if (raced) return raced as DayView;

    const version = await this.programs.versionById(log.programVersionId);
    const applied = applyMark(version.definition.items, log.marks, input.item, input.value);
    if (!applied) {
      throw new CoreError('validation_failed', 'This item is not in the rule of that day', {
        fields: [{ field: 'item', problems: [`${input.item} is not an item of ${day}`] }],
      });
    }
    await this.days.save(profileId, day, applied.marks, applied.complete);

    const view = this.view(day, today, version, applied.marks, applied.complete, enrollment);
    await this.marks.record({
      tenantId,
      profileId,
      opId: input.opId,
      day,
      item: input.item,
      value: applied.value,
      response: view,
    });
    await this.outbox.publish(DayMarked, {
      profile_id: profileId,
      day,
      item: input.item,
      value: applied.value,
      complete: applied.complete,
    });
    return view;
  }

  private view(
    day: Day,
    today: Day,
    version: ProgramVersion,
    marks: Marks,
    complete: boolean,
    enrollment: CurrentEnrollment,
  ): DayView {
    return {
      day,
      editable: isEditable(day, today),
      items: dayItems(version.definition.items, marks),
      complete,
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
