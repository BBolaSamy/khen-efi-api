import { SacramentsService } from './sacraments.service';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { logger } from '../../../platform/logging/logger';
import { Outbox } from '../../../platform/outbox/outbox';
import { CoreError } from '../../../platform/errors/core-error';
import {
  addDays,
  cairoToday,
  dateToDay,
  Day,
  daysBetween,
  isDay,
} from '../../../platform/time/day';
import { CurrentEnrollment, ProgramsService } from '../../programs';
import {
  HistoryDay,
  ProgressRules,
  ProgressService,
  ClosedDays,
  ProgressSnapshot,
  ProgressState,
  TreeView,
} from '../../progress';
import {
  applyMark,
  DayItem,
  dayItems,
  dayKind,
  earliestEditable,
  isEditable,
  ItemRule,
  itemsDone,
  Marks,
} from '../domain/day';
import {
  defaultWeekdays,
  itemsForDay,
  nextRuleVersion,
  ruleProblems,
  ruleVersionFor,
  weekdayOf,
  Weekdays,
} from '../domain/rule';
import { churchDayItems } from '../domain/church-day';
import { DayMarked, DaysForgotten } from '../events';
import { NotebookAdminCountsRepository, NotebookCounts } from '../infra/admin-counts.repository';
import { DayLogRepository } from '../infra/day-log.repository';
import { MarkEventRepository } from '../infra/mark-event.repository';
import { RuleVersionRepository } from '../infra/rule-version.repository';
import { SacramentRepository } from '../infra/sacrament.repository';

export interface ProgressBlock {
  streak: number;
  longestStreak: number;
  level: number;
  part: number;
  completeDays: number;
  daysNeeded: number;
  /** The streak milestone this mark reached; null otherwise and on reads. */
  streakMilestone: number | null;
  tree: TreeView;
}

/** Everything the notebook screen needs for one day (design section 11). */
export interface DayView {
  day: Day;
  editable: boolean;
  items: DayItem[];
  complete: boolean;
  progress: ProgressBlock;
}

/** The rule in force, as its owner sees it (design section 9). */
export interface RuleView {
  source: 'program' | 'personal';
  setBy: { kind: 'program' | 'account'; accountId: string | null };
  /** Null for the program's default rule. */
  effectiveDate: Day | null;
  weekdays: { weekday: number; items: ItemRule[] }[];
  /** A rule already set to start after today, the next one (S-087); null when none. */
  upcoming: (Omit<RuleView, 'upcoming' | 'effectiveDate'> & { effectiveDate: Day }) | null;
}

export interface MarkInput {
  opId: string;
  item: string;
  value: number;
}

/**
 * The first answer of a mark, as mark_event stored it. JSON gave its instants back as strings,
 * so the tree's thirst times become Dates again: the replay is the first answer, unchanged.
 */
function storedView(stored: unknown): DayView {
  const view = stored as DayView;
  if (!view.progress?.tree?.thirst) return view;
  const thirst = view.progress.tree.thirst as {
    since?: Date | string | null;
    diesAt?: Date | string | null;
  };
  const instant = (v: Date | string | null | undefined): Date | null =>
    v == null ? null : new Date(v);
  return {
    ...view,
    progress: {
      ...view.progress,
      tree: {
        ...view.progress.tree,
        thirst: {
          ...view.progress.tree.thirst,
          since: instant(thirst.since),
          diesAt: instant(thirst.diesAt),
        },
      },
    },
  };
}

/** The daily notebook. Runs in the request's unit of work, scoped to one profile. */
/** The longest range of days one read returns: about three months, for the day map. */
const MAX_RANGE_DAYS = 93;

@Injectable()
export class NotebookService {
  constructor(
    private readonly days: DayLogRepository,
    private readonly marks: MarkEventRepository,
    private readonly rules: RuleVersionRepository,
    private readonly sacraments: SacramentRepository,
    private readonly programs: ProgramsService,
    private readonly progress: ProgressService,
    private readonly outbox: Outbox,
    private readonly sacramentDates: SacramentsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly adminCountsRepo: NotebookAdminCountsRepository,
  ) {}

  /** The dashboard (S-101): marks, active profiles and complete days of a church, counted. */
  adminCounts(
    tenantId: string,
    from: string,
    to: string,
    since: { day: Date; week: Date; month: Date },
  ): Promise<NotebookCounts> {
    return this.adminCountsRepo.counts(tenantId, from, to, since);
  }

  /** The dashboard (S-102): each profile's latest marked day (by when the mark arrived). */
  lastMarkDays(profileIds: string[]): Promise<Map<string, string>> {
    return this.marks.lastMarkDays(profileIds);
  }

  /** NOTEBOOK_STATS (the restore check): the church's latest marked day. */
  latestDay(tenantId: string): Promise<string | null> {
    return this.days.latestDay(tenantId);
  }

  /** Confession and communion dates sent by Church Admin (S-060), for integration. */
  recordSacramentsFromChurchAdmin(
    ...args: Parameters<SacramentsService['recordFromChurchAdmin']>
  ): Promise<number> {
    return this.sacramentDates.recordFromChurchAdmin(...args);
  }

  /**
   * A servant rejected a provisional link: what was marked since it was made belonged to
   * someone else. Deletes it and rebuilds progress. Medals stay (they are never taken back;
   * assumption 95). Runs in system mode (the outbox handler).
   */
  async forgetSince(tenantId: string, profileId: string, since: Date): Promise<void> {
    const forgotten = await this.days.deleteCreatedSince(profileId, since);
    const dates = await this.sacraments.deleteOwnSince(profileId, since);
    logger.info(
      { profile_id: profileId, days: forgotten.length, dates },
      'rejected link: its marks were deleted',
    );
    await this.rebuildProgress(tenantId, profileId);
    if (forgotten.length > 0) {
      await this.outbox.publish(DaysForgotten, { profile_id: profileId, days: forgotten });
    }
  }

  /**
   * After a move to another stage (S-074): a personal rule holding items the new program
   * lacks ends today, and the new stage's own rule applies. Past days keep theirs.
   */
  async endRuleForeignToProgram(
    tenantId: string,
    profileId: string,
    now = new Date(),
  ): Promise<boolean> {
    const today = cairoToday(now);
    const version = ruleVersionFor(today, await this.rules.list(profileId));
    if (!version || !version.setByAccountId) return false;
    const items = (await this.programs.currentEnrollment(profileId)).version.definition.items;
    if (ruleProblems(version.weekdays, items).length === 0) return false;
    await this.rules.create({
      tenantId,
      profileId,
      effectiveDate: today,
      weekdays: defaultWeekdays(items),
      setByAccountId: null,
    });
    logger.info({ profile_id: profileId }, 'stage change: the personal rule ended');
    return true;
  }

  /** The program's items for the profile's stage: what a rule may contain. */
  async offeredItems(profileId: string): Promise<ItemRule[]> {
    return (await this.programs.currentEnrollment(profileId)).version.definition.items;
  }

  async ruleOpIdUsed(profileId: string, opId: string): Promise<boolean> {
    return this.rules.opIdUsed(profileId, opId);
  }

  /** S-075: the notebook's data of the profile, and its progress and medals. */
  async erase(profileId: string): Promise<Record<string, number>> {
    const notebook = await this.days.eraseAll(profileId);
    const sacraments = await this.sacraments.eraseAll(profileId);
    const rules = await this.rules.eraseAll(profileId);
    const progress = await this.progress.erase(profileId);
    return { ...notebook, sacraments, rule_versions: rules, ...progress };
  }

  /** Any mark or sacrament date: the profile is no longer empty. */
  async hasData(profileId: string): Promise<boolean> {
    return (await this.days.hasAny(profileId)) || (await this.sacraments.hasAny(profileId));
  }

  /**
   * Every calendar day between two days (both included, at most 93): complete, marked, or
   * neither. For the week strip, the day map and a follower's last days; no items.
   */
  async dayStatuses(
    profileId: string,
    from: string,
    to: string,
  ): Promise<{ day: Day; complete: boolean; marked: boolean }[]> {
    const problems: { field: string; problems: string[] }[] = [];
    if (!isDay(from)) problems.push({ field: 'from', problems: ['from must be YYYY-MM-DD'] });
    if (!isDay(to)) problems.push({ field: 'to', problems: ['to must be YYYY-MM-DD'] });
    if (problems.length === 0 && to < from) {
      problems.push({ field: 'to', problems: ['to must not be before from'] });
    }
    if (problems.length === 0 && daysBetween(from, to) > MAX_RANGE_DAYS - 1) {
      problems.push({ field: 'to', problems: [`at most ${MAX_RANGE_DAYS} days at a time`] });
    }
    if (problems.length > 0) {
      throw new CoreError('validation_failed', 'Not a range of days', { fields: problems });
    }
    const written = new Map((await this.days.range(profileId, from, to)).map((d) => [d.day, d]));
    const out: { day: Day; complete: boolean; marked: boolean }[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const w = written.get(d);
      out.push({ day: d, complete: w?.complete ?? false, marked: w?.marked ?? false });
    }
    return out;
  }

  async readDay(profileId: string, day: string, now = new Date()): Promise<DayView> {
    const today = cairoToday(now);
    this.assertReadable(day, today);
    const enrollment = await this.programs.currentEnrollment(profileId);
    const log = await this.days.find(profileId, day);
    // A day already written keeps the program and rule versions that were in force then.
    const version = log
      ? await this.programs.versionById(log.programVersionId)
      : enrollment.version;
    const ruleId = log ? log.ruleVersionId : await this.ruleIdFor(profileId, day);
    const items = await this.itemsOf(day, version.definition.items, ruleId);
    const progress = await this.progress.read(profileId, now, this.rulesOf(enrollment));
    return this.view(
      day,
      this.isOpen(day, now),
      items,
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
    if (replay) return storedView(replay);

    const today = cairoToday(now);
    this.assertReadable(day, today);
    if (!this.isOpen(day, now)) {
      throw new CoreError('conflict', 'This day can no longer be marked');
    }

    const enrollment = await this.programs.currentEnrollment(profileId);
    const log = await this.days.lockOrCreate({
      tenantId,
      profileId,
      day,
      programVersionId: enrollment.version.id,
      ruleVersionId: await this.ruleIdFor(profileId, day),
    });
    // A concurrent request with the same op_id may have committed while we waited for the lock.
    const raced = await this.marks.responseFor(profileId, input.opId);
    if (raced) return storedView(raced);

    const version = await this.programs.versionById(log.programVersionId);
    const items = await this.itemsOf(day, version.definition.items, log.ruleVersionId);
    const applied = applyMark(items, log.marks, input.item, input.value);
    if (!applied) {
      throw new CoreError('validation_failed', 'This item is not in the rule of that day', {
        fields: [{ field: 'item', problems: [`${input.item} is not an item of ${day}`] }],
      });
    }
    await this.days.save(
      profileId,
      day,
      applied.marks,
      applied.complete,
      itemsDone(items, applied.marks),
    );

    // Streak in the same transaction as the mark (design section 8, step 4).
    const progress = await this.progress.applyMark(
      {
        tenantId,
        profileId,
        day,
        today,
        now,
        levelSince: dateToDay(enrollment.levelSince),
        countedItems: version.definition.streak.counted_items,
        rules: this.rulesOf(enrollment),
        before: { marks: log.marks, complete: log.complete },
        after: { marks: applied.marks, complete: applied.complete },
      },
      () => this.history(profileId),
    );

    const view = this.view(
      day,
      this.isOpen(day, now),
      items,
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

  /** Open for marks: today, or a past day still inside the late-mark grace window. */
  private isOpen(day: Day, now: Date): boolean {
    return isEditable(day, cairoToday(now), earliestEditable(now, this.config.lateMarkGraceHours));
  }

  private view(
    day: Day,
    editable: boolean,
    items: ItemRule[],
    marks: Marks,
    complete: boolean,
    enrollment: CurrentEnrollment,
    progress: ProgressSnapshot,
  ): DayView {
    return {
      day,
      editable,
      items: dayItems(items, marks),
      complete,
      progress: this.progressBlock(enrollment, progress),
    };
  }

  /** The progress block: the same for the day response and GET .../progress. */
  private progressBlock(enrollment: CurrentEnrollment, progress: ProgressSnapshot): ProgressBlock {
    return {
      streak: progress.streak,
      longestStreak: progress.longestStreak,
      level: enrollment.level,
      part: enrollment.part,
      // A full part waits for the night's close to move on: never more than the part needs (S-088).
      completeDays: Math.min(
        progress.partCompleteDays,
        enrollment.version.definition.levels.days_per_part,
      ),
      daysNeeded: enrollment.version.definition.levels.days_per_part,
      streakMilestone: progress.milestone,
      tree: progress.tree,
    };
  }

  /** The profile's progress today: equal to the progress block of today's day response. */
  async readProgress(profileId: string, now = new Date()): Promise<ProgressBlock> {
    const enrollment = await this.programs.currentEnrollment(profileId);
    const progress = await this.progress.read(profileId, now, this.rulesOf(enrollment));
    return this.progressBlock(enrollment, progress);
  }

  /** The rule in force today, who set it and since when. */
  async readRule(profileId: string, now = new Date()): Promise<RuleView> {
    const today = cairoToday(now);
    const enrollment = await this.programs.currentEnrollment(profileId);
    const programItems = enrollment.version.definition.items;
    const versions = await this.rules.list(profileId);
    const version = ruleVersionFor(today, versions);
    const next = nextRuleVersion(today, versions);
    const shape = (v: typeof version) => {
      const weekdays = v?.weekdays ?? defaultWeekdays(programItems);
      return {
        // A version without a setter is the stage's own rule again (S-074).
        source: v?.setByAccountId ? ('personal' as const) : ('program' as const),
        setBy: v?.setByAccountId
          ? { kind: 'account' as const, accountId: v.setByAccountId }
          : { kind: 'program' as const, accountId: null },
        weekdays: weekdays.map((_, weekday) => ({
          weekday,
          // Any date with this weekday gives that weekday's items.
          items: itemsForDay(this.dayWithWeekday(weekday), programItems, weekdays),
        })),
      };
    };
    return {
      ...shape(version),
      effectiveDate: version?.effectiveDate ?? null,
      upcoming: next ? { ...shape(next), effectiveDate: next.effectiveDate } : null,
    };
  }

  /**
   * Sets a new personal rule from a date on (today or later): only items of the profile's
   * program. Past days keep the rule of their time. Who may call this comes with S-062.
   */
  async setRule(input: {
    tenantId: string;
    profileId: string;
    effectiveDate: Day;
    weekdays: Weekdays;
    setByAccountId: string | null;
    opId?: string;
    now?: Date;
  }): Promise<RuleView> {
    const today = cairoToday(input.now);
    if (!isDay(input.effectiveDate) || input.effectiveDate < today) {
      throw new CoreError('validation_failed', 'A rule starts today or later', {
        fields: [{ field: 'effective_date', problems: [`effective_date is before ${today}`] }],
      });
    }
    const enrollment = await this.programs.currentEnrollment(input.profileId);
    const problems = ruleProblems(input.weekdays, enrollment.version.definition.items);
    if (problems.length > 0) {
      throw new CoreError(
        'validation_failed',
        'The rule has items or targets the program does not allow',
        {
          fields: [{ field: 'weekdays', problems }],
        },
      );
    }
    await this.rules.create({
      tenantId: input.tenantId,
      profileId: input.profileId,
      effectiveDate: input.effectiveDate,
      weekdays: input.weekdays,
      setByAccountId: input.setByAccountId,
      opId: input.opId,
    });
    return this.readRule(input.profileId, input.now);
  }

  /** The personal rule version for a day, or null for the program's default. */
  private async ruleIdFor(profileId: string, day: Day): Promise<string | null> {
    return ruleVersionFor(day, await this.rules.list(profileId))?.id ?? null;
  }

  /** The items of a day under the given rule version (null: the program's items). */
  private async itemsOf(
    day: Day,
    programItems: ItemRule[],
    ruleId: string | null,
  ): Promise<ItemRule[]> {
    // The rule's items, then what the church's calendar keeps that day (S-089).
    if (!ruleId) return churchDayItems(day, programItems);
    const rule = await this.rules.byId(ruleId);
    return churchDayItems(day, itemsForDay(day, programItems, rule?.weekdays ?? null));
  }

  /** A fixed date that falls on the given weekday (2026-11-22 is a Sunday). */
  private dayWithWeekday(weekday: number): Day {
    const sunday = '2026-11-22';
    const d = new Date(`${sunday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + weekday);
    const day = d.toISOString().slice(0, 10);
    if (weekdayOf(day) !== weekday) throw new Error('weekday arithmetic failed');
    return day;
  }

  /** Recalculates the profile's progress from day_log. Used by `npm run progress:rebuild`. */
  async rebuildProgress(tenantId: string, profileId: string): Promise<ProgressState> {
    const enrollment = await this.programs.currentEnrollment(profileId);
    return this.progress.rebuild(
      tenantId,
      profileId,
      await this.history(profileId),
      this.rulesOf(enrollment),
      dateToDay(enrollment.levelSince),
    );
  }

  /**
   * Recounts the items reached of every day of the profile from its marks and that day's rule
   * (progress:rebuild: days written before points existed, S-086). Returns the days changed.
   */
  async rebuildPoints(profileId: string): Promise<number> {
    let changed = 0;
    for (const d of await this.days.allDays(profileId)) {
      const version = await this.programs.versionById(d.programVersionId);
      const items = await this.itemsOf(d.day, version.definition.items, d.ruleVersionId);
      const done = itemsDone(items, d.marks);
      if (done !== d.itemsDone) {
        await this.days.setItemsDone(profileId, d.day, done);
        changed++;
      }
    }
    return changed;
  }

  /** Items reached and complete days of each profile in a range (the points board, S-086). */
  pointsBetween(profileIds: string[], from: Day, to: Day) {
    return this.days.pointsBetween(profileIds, from, to);
  }

  /**
   * Closes every day of the profile after its last closed one, up to `through`. Runs in
   * system mode for the profile's church (the nightly close).
   */
  async closeProfile(tenantId: string, profileId: string, through: Day): Promise<ClosedDays> {
    const enrollment = await this.programs.currentEnrollment(profileId);
    const enrolledOn = await this.programs.firstEnrollmentDay(profileId);
    const firstLog = await this.days.firstDay(profileId);
    const firstDay = firstLog && firstLog < enrolledOn ? firstLog : enrolledOn;
    return this.progress.closeDays(
      {
        tenantId,
        profileId,
        through,
        firstDay,
        rules: this.rulesOf(enrollment),
        levels: enrollment.version.definition.levels,
      },
      () => this.days.allDays(profileId),
    );
  }

  /** Milestones and tree thresholds come from the profile's current program version. */
  private rulesOf(enrollment: CurrentEnrollment): ProgressRules {
    const { definition } = enrollment.version;
    return { milestones: definition.streak.milestones, tree: definition.tree };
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
