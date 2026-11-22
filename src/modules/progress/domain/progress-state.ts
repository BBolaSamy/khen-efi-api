import type { Day } from '../../../platform/time/day';
import { EMPTY_STREAK, StreakState } from './streak';
import { NO_TREE, TreeState } from './tree';

/** Everything progress keeps for a profile; all of it can be rebuilt from day_log. */
export interface ProgressState {
  streak: StreakState;
  tree: TreeState;
  /** Complete days on or after the start of the current part (enrollment.level_since). */
  partCompleteDays: number;
  /** The last day the nightly close handled (S-021); null before the first close. */
  closedThrough: Day | null;
}

export const EMPTY_PROGRESS: ProgressState = {
  streak: { ...EMPTY_STREAK },
  tree: { ...NO_TREE },
  partCompleteDays: 0,
  closedThrough: null,
};
