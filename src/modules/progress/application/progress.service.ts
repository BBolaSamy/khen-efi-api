import { Injectable } from '@nestjs/common';
import { Day } from '../../../shared/day';
import {
  applyDayChange,
  countsForStreak,
  displayedStreak,
  Milestones,
  reachedMilestone,
  rebuildStreak,
  StreakState,
} from '../domain/streak';
import { ProgressRepository } from '../infra/progress.repository';

type Marks = Record<string, number>;

/** A day of history, with the counted items of the version it was written under. */
export interface HistoryDay {
  day: Day;
  marks: Marks;
  complete: boolean;
  countedItems: string[];
}

export interface MarkedDay {
  tenantId: string;
  profileId: string;
  day: Day;
  today: Day;
  countedItems: string[];
  milestones: Milestones;
  before: { marks: Marks; complete: boolean };
  after: { marks: Marks; complete: boolean };
}

export interface ProgressSnapshot {
  streak: number;
  longestStreak: number;
  completeDays: number;
  /** The streak milestone this mark reached, if any. */
  milestone: number | null;
}

/**
 * Streak and complete days. notebook calls it inside the mark transaction; progress never
 * reads notebook's tables: when it needs history, notebook hands it over.
 */
@Injectable()
export class ProgressService {
  constructor(private readonly progress: ProgressRepository) {}

  async read(profileId: string, today: Day): Promise<ProgressSnapshot> {
    const state = await this.progress.find(profileId);
    return this.snapshot(state, today, null);
  }

  async applyMark(
    input: MarkedDay,
    history: () => Promise<HistoryDay[]>,
  ): Promise<ProgressSnapshot> {
    const before = await this.progress.lock(input.tenantId, input.profileId);
    const fast = applyDayChange(before, {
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
    const after = fast === 'rebuild' ? this.fromHistory(await history()) : fast;
    await this.progress.save(input.tenantId, input.profileId, after);
    const shownBefore = displayedStreak(before, input.today);
    const shownAfter = displayedStreak(after, input.today);
    return this.snapshot(
      after,
      input.today,
      reachedMilestone(shownBefore, shownAfter, input.milestones),
    );
  }

  /** Recalculates from every day and stores the result. */
  async rebuild(tenantId: string, profileId: string, days: HistoryDay[]): Promise<StreakState> {
    await this.progress.lock(tenantId, profileId);
    const state = this.fromHistory(days);
    await this.progress.save(tenantId, profileId, state);
    return state;
  }

  async stored(profileId: string): Promise<StreakState> {
    return this.progress.find(profileId);
  }

  private fromHistory(days: HistoryDay[]): StreakState {
    return rebuildStreak(
      days.map((d) => ({
        day: d.day,
        counted: countsForStreak(d.countedItems, d.marks),
        complete: d.complete,
      })),
    );
  }

  private snapshot(state: StreakState, today: Day, milestone: number | null): ProgressSnapshot {
    return {
      streak: displayedStreak(state, today),
      longestStreak: state.longest,
      completeDays: state.completeDays,
      milestone,
    };
  }
}
