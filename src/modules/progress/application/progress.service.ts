import { Injectable } from '@nestjs/common';
import { Outbox } from '../../../platform/outbox/outbox';
import { addDays, Day, dayToDate } from '../../../shared/day';
import { ProgramsService } from '../../programs';
import { LevelConfig, LevelPosition, promotion } from '../domain/levels';
import { LevelUp } from '../events';
import { ProgressState } from '../domain/progress-state';
import {
  applyDayChange,
  countsForStreak,
  displayedStreak,
  Milestones,
  reachedMilestone,
  rebuildStreak,
} from '../domain/streak';
import { applyTreeChange, isThirsty, rebuildTree, TreeConfig } from '../domain/tree';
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
export interface ProgressRules {
  milestones: Milestones;
  tree: TreeConfig;
}

export interface MarkedDay {
  tenantId: string;
  profileId: string;
  day: Day;
  today: Day;
  /** Start of the current part: complete days from here count toward it. */
  levelSince: Day;
  countedItems: string[];
  rules: ProgressRules;
  before: { marks: Marks; complete: boolean };
  after: { marks: Marks; complete: boolean };
}

export interface TreeView {
  stage: number;
  thirsty: boolean;
  fruits: number;
  branches: number;
  dead: boolean;
  plantedOn: Day | null;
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
  ) {}

  async read(profileId: string, today: Day, rules: ProgressRules): Promise<ProgressSnapshot> {
    const state = await this.progress.find(profileId);
    return this.snapshot(state, today, rules, null);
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
    const after: ProgressState =
      streak === 'rebuild' || tree === 'rebuild'
        ? this.fromHistory(await history(), before.closedThrough, input.rules, input.levelSince)
        : { ...before, streak, tree, partCompleteDays: before.partCompleteDays + inPart };
    await this.progress.save(input.tenantId, input.profileId, after);
    const shownBefore = displayedStreak(before.streak, input.today);
    const shownAfter = displayedStreak(after.streak, input.today);
    return this.snapshot(
      after,
      input.today,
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

  async stored(profileId: string): Promise<ProgressState> {
    return this.progress.find(profileId);
  }

  /**
   * Promotes the profile when its current part is full: moves the enrollment to the next
   * part or level from the day after `closedDay`, restarts the part count, emits level.up.
   * Called by the nightly close (S-021). Returns the new position, or null.
   */
  async promoteIfDue(input: {
    tenantId: string;
    profileId: string;
    closedDay: Day;
    levels: LevelConfig;
  }): Promise<LevelPosition | null> {
    const state = await this.progress.lock(input.tenantId, input.profileId);
    const enrollment = await this.programs.currentEnrollment(input.profileId);
    const from = { level: enrollment.level, part: enrollment.part };
    const next = promotion(from, state.partCompleteDays, input.levels);
    if (!next) return null;
    const since = addDays(input.closedDay, 1);
    await this.programs.setLevel(input.profileId, next.level, next.part, dayToDate(since));
    await this.progress.save(input.tenantId, input.profileId, { ...state, partCompleteDays: 0 });
    await this.outbox.publish(LevelUp, {
      profile_id: input.profileId,
      level: next.level,
      part: next.part,
      from_level: from.level,
      from_part: from.part,
    });
    return next;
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
    today: Day,
    rules: ProgressRules,
    milestone: number | null,
  ): ProgressSnapshot {
    const { tree } = state;
    return {
      streak: displayedStreak(state.streak, today),
      longestStreak: state.streak.longest,
      completeDays: state.streak.completeDays,
      partCompleteDays: state.partCompleteDays,
      milestone,
      tree: {
        stage: tree.stage,
        thirsty: isThirsty(tree, today, rules.tree),
        fruits: tree.fruits,
        branches: tree.branches,
        dead: tree.dead,
        plantedOn: tree.plantedOn,
      },
    };
  }
}
