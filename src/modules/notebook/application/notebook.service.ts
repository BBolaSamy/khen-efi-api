import { Injectable } from '@nestjs/common';
import { Outbox } from '../../../platform/outbox/outbox';
import { CoreError } from '../../../platform/errors/core-error';
import { cairoToday, Day, isDay } from '../../../shared/day';
import { CurrentEnrollment, ProgramsService, ProgramVersion } from '../../programs';
import { HistoryDay, ProgressService, ProgressSnapshot, StreakState } from '../../progress';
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
  /** The streak milestone this mark reached; null otherwise and on reads. */
  streakMilestone: number | null;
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
    private readonly progress: ProgressService,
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
    const progress = await this.progress.read(profileId, today);
    return this.view(
      day,
      today,
      version,
      log?.marks ?? {},
      log?.complete ?? false,
      enrollment,
      progress,
    );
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

    // Streak in the same transaction as the mark (design section 8, step 4).
    const progress = await this.progress.applyMark(
      {
        tenantId,
        profileId,
        day,
        today,
        countedItems: version.definition.streak.counted_items,
        milestones: version.definition.streak.milestones,
        before: { marks: log.marks, complete: log.complete },
        after: { marks: applied.marks, complete: applied.complete },
      },
      () => this.history(profileId),
    );

    const view = this.view(
      day,
      today,
      version,
      applied.marks,
      applied.complete,
      enrollment,
      progress,
    );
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
    progress: ProgressSnapshot,
  ): DayView {
    return {
      day,
      editable: isEditable(day, today),
      items: dayItems(version.definition.items, marks),
      complete,
      progress: {
        streak: progress.streak,
        longestStreak: progress.longestStreak,
        level: enrollment.level,
        part: enrollment.part,
        // Every complete day counts toward part 1 until levels move (S-020).
        completeDays: progress.completeDays,
        daysNeeded: enrollment.version.definition.levels.days_per_part,
        streakMilestone: progress.milestone,
      },
    };
  }

  /** Recalculates the profile's progress from day_log. Used by `npm run progress:rebuild`. */
  async rebuildProgress(tenantId: string, profileId: string): Promise<StreakState> {
    return this.progress.rebuild(tenantId, profileId, await this.history(profileId));
  }

  /** Profiles that have days, in the current scope. */
  profilesWithDays(): Promise<string[]> {
    return this.days.profilesWithDays();
  }

  /** Every day with the counted items of the version it was written under. */
  private async history(profileId: string): Promise<HistoryDay[]> {
    const days = await this.days.allDays(profileId);
    const counted = new Map<string, string[]>();
    for (const id of new Set(days.map((d) => d.programVersionId))) {
      counted.set(id, (await this.programs.versionById(id)).definition.streak.counted_items);
    }
    return days.map((d) => ({
      day: d.day,
      marks: d.marks,
      complete: d.complete,
      countedItems: counted.get(d.programVersionId) ?? [],
    }));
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
