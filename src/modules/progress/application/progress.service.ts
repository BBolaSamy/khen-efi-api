import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { addDays, cairoToday, dateToDay, Day, dayToDate } from '../../../platform/time/day';
import { ProgramsService } from '../../programs';
import { LevelConfig, LevelPosition, partFullOn, promotion } from '../domain/levels';
import { DayClosed, LevelUp } from '../events';
import { EMPTY_PROGRESS, ProgressState } from '../domain/progress-state';
import {
  applyDayChange,
  countsForStreak,
  displayedStreak,
  Milestones,
  reachedMilestone,
  rebuildStreak,
} from '../domain/streak';
import {
  applyTreeChange,
  isThirsty,
  onDayClosed,
  rebuildTree,
  stageRule,
  Thirst,
  thirstOf,
  TreeConfig,
  TreeState,
} from '../domain/tree';
import { MedalRepository } from '../infra/medal.repository';
import { MedalsService, MedalView } from './medals.service';
import { ProgressRepository } from '../infra/progress.repository';

type Marks = Record<string, number>;

/** A day of history, with the counted items of the version it was written under. */
export interface HistoryDay {
  day: Day;
  marks: Marks;
  complete: boolean;
  countedItems: string[];
}

/** The rules progress needs from the profile's program version. */
/** Where a profile stands after its level was set by hand. */
export interface LevelChange {
  level: number;
  part: number;
  levelSince: Day;
  completeDays: number;
  daysNeeded: number;
}

/** A follower's view of one profile's progress. */
export interface ProgressSummary {
  streak: number;
  longestStreak: number;
  completeDays: number;
  level: number | null;
  part: number | null;
  stage: string | null;
  medals: number;
  tree: { stage: number; thirsty: boolean; dead: boolean; thirst: Thirst };
}

export interface ProgressRules {
  milestones: Milestones;
  tree: TreeConfig;
}

export interface MarkedDay {
  tenantId: string;
  profileId: string;
  day: Day;
  today: Day;
  /** The instant of the mark: the tree's thirst is counted in hours up to it. */
  now: Date;
  /** Start of the current part: complete days from here count toward it. */
  levelSince: Day;
  countedItems: string[];
  rules: ProgressRules;
  before: { marks: Marks; complete: boolean };
  after: { marks: Marks; complete: boolean };
}

export interface ClosedDays {
  closed: Day[];
  promoted: LevelPosition[];
}

export interface TreeView {
  stage: number;
  /** The shape the app draws (seed, sprout ...) and its step within it; null with no tree. */
  shape: string | null;
  shapePart: number | null;
  shapeParts: number | null;
  /** Days the current stage lasts without water. */
  enduresDays: number | null;
  /** Closed complete days of this tree (the stage follows them). */
  daysOnTree: number;
  /** Closed complete days the next stage starts from; null on the last stage or with no tree. */
  nextStageFrom: number | null;
  thirsty: boolean;
  thirst: Thirst;
  /** Always 0 since the owner's tree rules of 27 November 2026 (kept for the contract). */
  fruits: number;
  branches: number;
  dead: boolean;
  plantedOn: Day | null;
}

/** What the app shows of a tree at an instant: the server decides, the app draws. */
export function treeView(
  tree: TreeState,
  closedThrough: Day | null,
  now: Date,
  config: TreeConfig,
): TreeView {
  const rule = stageRule(tree, config);
  const next = rule ? config.stages[rule.stage] : undefined;
  const thirst = thirstOf(tree, closedThrough, now, config);
  return {
    stage: tree.stage,
    shape: rule?.name ?? null,
    shapePart: rule?.part ?? null,
    shapeParts: rule?.parts ?? null,
    enduresDays: rule?.endures_days ?? null,
    daysOnTree: tree.stageDays,
    nextStageFrom: rule && next ? next.from_complete_days : null,
    thirsty: isThirsty(thirst),
    thirst,
    fruits: tree.fruits,
    branches: tree.branches,
    dead: thirst.state === 'dead',
    plantedOn: tree.plantedOn,
  };
}

export interface ProgressSnapshot {
  streak: number;
  longestStreak: number;
  /** Every complete day. */
  completeDays: number;
  /** Complete days counted toward the current part. */
  partCompleteDays: number;
  /** The streak milestone this mark reached, if any. */
  milestone: number | null;
  tree: TreeView;
}

/**
 * Streak, tree and complete days. notebook calls it inside the mark transaction; progress
 * never reads notebook's tables: when it needs history, notebook hands it over.
 */
@Injectable()
export class ProgressService {
  constructor(
    private readonly progress: ProgressRepository,
    private readonly programs: ProgramsService,
    private readonly outbox: Outbox,
    private readonly medals: MedalRepository,
    private readonly medalList: MedalsService,
  ) {}

  /** The dashboard (S-101): medals awarded per day in a church (system mode). */
  medalsPerDay(tenantId: string, from: string, to: string): Promise<Map<string, number>> {
    return this.medals.awardedPerDay(tenantId, from, to);
  }

  /** Every medal of the profile with its date or its progress (a follower's view, S-057). */
  async medalsOf(profileId: string): Promise<MedalView[]> {
    return this.medalList.list(profileId);
  }

  async read(profileId: string, now: Date, rules: ProgressRules): Promise<ProgressSnapshot> {
    const state = await this.progress.find(profileId);
    return this.snapshot(state, now, rules, null);
  }

  async applyMark(
    input: MarkedDay,
    history: () => Promise<HistoryDay[]>,
  ): Promise<ProgressSnapshot> {
    const before = await this.progress.lock(input.tenantId, input.profileId);
    const streak = applyDayChange(before.streak, {
      day: input.day,
      before: {
        counted: countsForStreak(input.countedItems, input.before.marks),
        complete: input.before.complete,
      },
      after: {
        counted: countsForStreak(input.countedItems, input.after.marks),
        complete: input.after.complete,
      },
    });
    const tree = applyTreeChange(
      before.tree,
      {
        day: input.day,
        completeBefore: input.before.complete,
        completeAfter: input.after.complete,
      },
      input.rules.tree,
    );
    const completeDelta = Number(input.after.complete) - Number(input.before.complete);
    const inPart = input.day >= input.levelSince ? completeDelta : 0;
    // A mark on a past day (a late mark) may change history the stored state summarises,
    // including days the nightly close already closed: recalculate from every day.
    const late = input.day < input.today;
    const after: ProgressState =
      late || streak === 'rebuild' || tree === 'rebuild'
        ? this.fromHistory(await history(), before.closedThrough, input.rules, input.levelSince)
        : { ...before, streak, tree, partCompleteDays: before.partCompleteDays + inPart };
    await this.progress.save(input.tenantId, input.profileId, after);
    const shownBefore = displayedStreak(before.streak, input.today);
    const shownAfter = displayedStreak(after.streak, input.today);
    return this.snapshot(
      after,
      input.now,
      input.rules,
      reachedMilestone(shownBefore, shownAfter, input.rules.milestones),
    );
  }

  /** Recalculates everything from every day and stores the result. */
  async rebuild(
    tenantId: string,
    profileId: string,
    days: HistoryDay[],
    rules: ProgressRules,
    levelSince: Day,
  ): Promise<ProgressState> {
    const current = await this.progress.lock(tenantId, profileId);
    const state = this.fromHistory(days, current.closedThrough, rules, levelSince);
    await this.progress.save(tenantId, profileId, state);
    return state;
  }

  /**
   * What a follower sees of each profile (S-056): streak, level, tree. A fixed number of
   * queries whatever the number of profiles. System mode.
   */
  async summaries(profileIds: string[], now: Date): Promise<Map<string, ProgressSummary>> {
    const [states, enrollments, medals] = await Promise.all([
      this.progress.findMany(profileIds),
      this.programs.currentMany(profileIds),
      this.medals.countMany(profileIds),
    ]);
    const versionIds = [...new Set([...enrollments.values()].map((e) => e.programVersionId))];
    const versions = new Map(
      await Promise.all(
        versionIds.map(async (id) => [id, await this.programs.versionById(id)] as const),
      ),
    );
    const out = new Map<string, ProgressSummary>();
    for (const id of profileIds) {
      const state = states.get(id) ?? structuredClone(EMPTY_PROGRESS);
      const enrollment = enrollments.get(id);
      const version = enrollment && versions.get(enrollment.programVersionId);
      const tree = version
        ? treeView(state.tree, state.closedThrough, now, version.definition.tree)
        : null;
      out.set(id, {
        streak: state.streak.current,
        longestStreak: state.streak.longest,
        completeDays: state.streak.completeDays,
        level: enrollment?.level ?? null,
        part: enrollment?.part ?? null,
        stage: enrollment?.stage ?? null,
        medals: medals.get(id) ?? 0,
        tree: {
          stage: state.tree.stage,
          thirsty: tree?.thirsty ?? false,
          dead: tree?.dead ?? state.tree.dead,
          thirst: tree?.thirst ?? {
            level: 0,
            state: 'none',
            hours: null,
            since: null,
            diesAt: null,
          },
        },
      });
    }
    return out;
  }

  /**
   * A follower with set_rule changes the level by hand (S-063). The new part starts
   * tomorrow, so its complete days start from zero (a day already complete today counts for
   * neither part, and a rebuild agrees). The owner is notified. Same op_id: no change.
   */
  async setLevelByHand(input: {
    tenantId: string;
    profileId: string;
    opId: string;
    level: number;
    part: number;
    now: Date;
  }): Promise<LevelChange> {
    const enrollment = await this.programs.currentEnrollment(input.profileId);
    const config = enrollment.version.definition.levels;
    const answer = (level: number, part: number, since: Date, completeDays: number) => ({
      level,
      part,
      levelSince: dateToDay(since),
      completeDays,
      daysNeeded: config.days_per_part,
    });
    if (await this.programs.levelOpIdUsed(input.profileId, input.opId)) {
      const state = await this.progress.find(input.profileId);
      return answer(
        enrollment.level,
        enrollment.part,
        enrollment.levelSince,
        state.partCompleteDays,
      );
    }
    const problems: string[] = [];
    if (!Number.isInteger(input.level) || input.level < 1 || input.level > config.count) {
      problems.push(`level is 1 to ${config.count}`);
    }
    if (!Number.isInteger(input.part) || input.part < 1 || input.part > config.parts_per_level) {
      problems.push(`part is 1 to ${config.parts_per_level}`);
    }
    if (problems.length > 0) {
      throw new CoreError('validation_failed', 'No such level or part in this program', {
        fields: [{ field: 'level', problems }],
      });
    }
    const since = dayToDate(addDays(cairoToday(input.now), 1));
    await this.programs.setLevel(input.profileId, input.level, input.part, since, input.opId);
    const state = await this.progress.lock(input.tenantId, input.profileId);
    await this.progress.save(input.tenantId, input.profileId, { ...state, partCompleteDays: 0 });
    await this.programs.requestNotification({
      profileId: input.profileId,
      kind: 'level_changed',
      template: 'level_changed',
      params: { level: input.level, part: input.part },
      dedupeKey: `level_changed:${input.opId}`,
    });
    return answer(input.level, input.part, since, 0);
  }

  /** S-075: the profile's progress and medals, deleted with its whole data. */
  async erase(profileId: string): Promise<{ progress: number; medals: number }> {
    return this.progress.erase(profileId);
  }

  async stored(profileId: string): Promise<ProgressState> {
    return this.progress.find(profileId);
  }

  /**
   * The nightly close of one profile: every day after the last closed one, up to `through`,
   * in order. Each day applies the end-of-day tree rules, emits day.closed and promotes the
   * level when the part is full. A day closes once: running it again changes nothing.
   * `factsFrom(from)` gives whether each day from `from` on is complete (notebook's data).
   */
  async closeDays(
    input: {
      tenantId: string;
      profileId: string;
      through: Day;
      /** Where a profile that was never closed starts. */
      firstDay: Day;
      rules: ProgressRules;
      levels: LevelConfig;
    },
    history: () => Promise<{ day: Day; complete: boolean }[]>,
  ): Promise<ClosedDays> {
    let state = await this.progress.lock(input.tenantId, input.profileId);
    const from = state.closedThrough ? addDays(state.closedThrough, 1) : input.firstDay;
    if (from > input.through) return { closed: [], promoted: [] };

    const facts = await history();
    const complete = new Map(facts.map((f) => [f.day, f.complete]));
    const range: Day[] = [];
    for (let d = from; d <= input.through; d = addDays(d, 1)) range.push(d);

    // The tree already saw every complete day, including any after these days. Closing a
    // missed day that comes before one of them must be replayed in day order.
    const last = state.tree.lastCompleteDay;
    const outOfOrder = last !== null && range.some((d) => !complete.get(d) && d < last);
    let tree = state.tree;
    if (outOfOrder) {
      tree = rebuildTree(facts, input.through, input.rules.tree);
    } else {
      for (const d of range)
        tree = onDayClosed(tree, d, complete.get(d) ?? false, input.rules.tree);
    }
    state = { ...state, tree, closedThrough: input.through };

    const result: ClosedDays = { closed: [], promoted: [] };
    for (const d of range) {
      await this.outbox.publish(DayClosed, {
        profile_id: input.profileId,
        day: d,
        complete: complete.get(d) ?? false,
      });
      result.closed.push(d);
      const promoted = await this.promoteAt(input.profileId, state, d, facts, input.levels);
      if (promoted) {
        state = { ...state, partCompleteDays: promoted.partCompleteDays };
        result.promoted.push(promoted.position);
      }
    }
    await this.progress.save(input.tenantId, input.profileId, state);
    return result;
  }

  /**
   * Promotes the profile when its current part is full at the end of `closedDay`: moves the
   * enrollment to the next part or level from the next day, restarts the part count,
   * emits level.up. Returns the new position, or null.
   */
  async promoteIfDue(input: {
    tenantId: string;
    profileId: string;
    closedDay: Day;
    levels: LevelConfig;
  }): Promise<LevelPosition | null> {
    const state = await this.progress.lock(input.tenantId, input.profileId);
    const promoted = await this.promoteAt(
      input.profileId,
      state,
      input.closedDay,
      [],
      input.levels,
    );
    if (!promoted) return null;
    await this.progress.save(input.tenantId, input.profileId, {
      ...state,
      partCompleteDays: promoted.partCompleteDays,
    });
    return promoted.position;
  }

  /**
   * `later` lists the known days after `closedDay`: complete ones were already counted into
   * the part by their marks, so they are taken out to judge the part at the end of
   * `closedDay`, and carried into the new part after a promotion.
   */
  private async promoteAt(
    profileId: string,
    state: ProgressState,
    closedDay: Day,
    later: { day: Day; complete: boolean }[],
    levels: LevelConfig,
  ): Promise<{ position: LevelPosition; partCompleteDays: number } | null> {
    const enrollment = await this.programs.currentEnrollment(profileId);
    const levelSince = dateToDay(enrollment.levelSince);
    const from = { level: enrollment.level, part: enrollment.part };
    let next: LevelPosition | null;
    let since: Day;
    let completeAfter: number;
    const known = later.filter((f) => f.complete).map((f) => f.day);
    const fullOn = known.length > 0 ? partFullOn(known, levelSince, levels.days_per_part) : null;
    if (fullOn !== null) {
      // With the days known: the part moves from the day after the one that filled it, even
      // when a late mark filled a day already closed, and the complete days after it are the
      // new part's (S-088). On time, that day is `closedDay` itself.
      if (fullOn > closedDay) return null;
      next = promotion(from, levels.days_per_part, levels);
      since = addDays(fullOn, 1);
      completeAfter = known.filter((d) => d > fullOn && d >= levelSince).length;
    } else {
      completeAfter = later.filter(
        (f) => f.complete && f.day > closedDay && f.day >= levelSince,
      ).length;
      next = promotion(from, state.partCompleteDays - completeAfter, levels);
      since = addDays(closedDay, 1);
    }
    if (!next) return null;
    await this.programs.setLevel(profileId, next.level, next.part, dayToDate(since));
    await this.outbox.publish(LevelUp, {
      profile_id: profileId,
      level: next.level,
      part: next.part,
      from_level: from.level,
      from_part: from.part,
    });
    return { position: next, partCompleteDays: completeAfter };
  }

  private fromHistory(
    days: HistoryDay[],
    closedThrough: Day | null,
    rules: ProgressRules,
    levelSince: Day,
  ): ProgressState {
    return {
      partCompleteDays: days.filter((d) => d.complete && d.day >= levelSince).length,
      streak: rebuildStreak(
        days.map((d) => ({
          day: d.day,
          counted: countsForStreak(d.countedItems, d.marks),
          complete: d.complete,
        })),
      ),
      tree: rebuildTree(days, closedThrough, rules.tree),
      closedThrough,
    };
  }

  private snapshot(
    state: ProgressState,
    now: Date,
    rules: ProgressRules,
    milestone: number | null,
  ): ProgressSnapshot {
    const today = cairoToday(now);
    return {
      streak: displayedStreak(state.streak, today),
      longestStreak: state.streak.longest,
      completeDays: state.streak.completeDays,
      partCompleteDays: state.partCompleteDays,
      milestone,
      tree: treeView(state.tree, state.closedThrough, now, rules.tree),
    };
  }
}
