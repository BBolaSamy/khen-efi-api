import { Injectable } from '@nestjs/common';
import { Day } from '../../../shared/day';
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
  completeDays: number;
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
  constructor(private readonly progress: ProgressRepository) {}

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
    const after: ProgressState =
      streak === 'rebuild' || tree === 'rebuild'
        ? this.fromHistory(await history(), before.closedThrough, input.rules)
        : { ...before, streak, tree };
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
  ): Promise<ProgressState> {
    const current = await this.progress.lock(tenantId, profileId);
    const state = this.fromHistory(days, current.closedThrough, rules);
    await this.progress.save(tenantId, profileId, state);
    return state;
  }

  async stored(profileId: string): Promise<ProgressState> {
    return this.progress.find(profileId);
  }

  private fromHistory(
    days: HistoryDay[],
    closedThrough: Day | null,
    rules: ProgressRules,
  ): ProgressState {
    return {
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
