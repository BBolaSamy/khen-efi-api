import { addDays, Day, daysBetween } from '../../../platform/time/day';

/**
 * The tree (design section 8): grows with complete days, gives fruit and branches, gets
 * thirsty, dies after too many missed days, and is planted again by the next complete day.
 * NOT E3traf's tree.ts (its source is missing): rules assumed from section 8 and listed in
 * docs/assumptions.md. Every threshold comes from the program version.
 */
export interface TreeConfig {
  stages: { stage: number; from_complete_days: number }[];
  fruit_after_streak: number;
  branch_every_complete_days: number;
  thirsty_after_missed_days: number;
  dies_after_missed_days: number;
}

export interface TreeState {
  plantedOn: Day | null;
  /** 0 before the first planting. */
  stage: number;
  completeDays: number;
  /** Complete days in a row up to lastCompleteDay. */
  run: number;
  lastCompleteDay: Day | null;
  fruits: number;
  branches: number;
  /** Closed days in a row without completion. */
  missedInRow: number;
  dead: boolean;
  treesPlanted: number;
}

export const NO_TREE: TreeState = {
  plantedOn: null,
  stage: 0,
  completeDays: 0,
  run: 0,
  lastCompleteDay: null,
  fruits: 0,
  branches: 0,
  missedInRow: 0,
  dead: false,
  treesPlanted: 0,
};

export function stageFor(completeDays: number, config: TreeConfig): number {
  let stage = 0;
  for (const s of config.stages) if (completeDays >= s.from_complete_days) stage = s.stage;
  return stage;
}

/** A complete day: plants the tree if there is none or it died, then grows it. */
export function onCompleteDay(state: TreeState, day: Day, config: TreeConfig): TreeState {
  const planted =
    state.plantedOn === null || state.dead
      ? { ...NO_TREE, plantedOn: day, treesPlanted: state.treesPlanted + 1 }
      : state;
  const continues = planted.lastCompleteDay !== null && addDays(planted.lastCompleteDay, 1) === day;
  const run = continues ? planted.run + 1 : 1;
  const completeDays = planted.completeDays + 1;
  return {
    ...planted,
    stage: stageFor(completeDays, config),
    completeDays,
    run,
    lastCompleteDay: day,
    fruits: planted.fruits + (run % config.fruit_after_streak === 0 ? 1 : 0),
    branches: planted.branches + (completeDays % config.branch_every_complete_days === 0 ? 1 : 0),
    missedInRow: 0,
  };
}

/** The end of a day (nightly close): a missed day counts toward thirst and death. */
export function onDayClosed(
  state: TreeState,
  day: Day,
  complete: boolean,
  config: TreeConfig,
): TreeState {
  if (state.plantedOn === null || state.dead || day < state.plantedOn) return state;
  if (complete) return { ...state, missedInRow: 0 };
  const missedInRow = state.missedInRow + 1;
  return { ...state, missedInRow, dead: missedInRow >= config.dies_after_missed_days };
}

/** Thirsty when the days missed since the last complete one reach the threshold. Today is still open. */
export function isThirsty(state: TreeState, today: Day, config: TreeConfig): boolean {
  if (state.plantedOn === null || state.dead || state.lastCompleteDay === null) return false;
  const missed = daysBetween(state.lastCompleteDay, today) - 1;
  return missed >= config.thirsty_after_missed_days;
}

/**
 * The whole tree from history: every calendar day from the first known one, a complete day
 * grows it, and each day up to `closedThrough` is closed. The reference the fast path matches.
 */
export function rebuildTree(
  facts: { day: Day; complete: boolean }[],
  closedThrough: Day | null,
  config: TreeConfig,
): TreeState {
  if (facts.length === 0) return { ...NO_TREE };
  const complete = new Set(facts.filter((f) => f.complete).map((f) => f.day));
  const days = facts.map((f) => f.day).sort();
  const first = days[0]!;
  const lastFact = days[days.length - 1]!;
  const last = closedThrough && closedThrough > lastFact ? closedThrough : lastFact;
  let state = { ...NO_TREE };
  for (let d = first; d <= last; d = addDays(d, 1)) {
    if (complete.has(d)) state = onCompleteDay(state, d, config);
    if (closedThrough !== null && d <= closedThrough) {
      state = onDayClosed(state, d, complete.has(d), config);
    }
  }
  return state;
}

/**
 * The fast path for a mark: a day that just became complete and is newer than every other
 * complete day grows the tree; nothing else changes it until the day closes. Anything else
 * (a day that stops being complete, an older day) needs a rebuild.
 */
export function applyTreeChange(
  state: TreeState,
  change: { day: Day; completeBefore: boolean; completeAfter: boolean },
  config: TreeConfig,
): TreeState | 'rebuild' {
  if (change.completeBefore === change.completeAfter) return state;
  if (!change.completeAfter) return 'rebuild';
  if (state.lastCompleteDay !== null && change.day <= state.lastCompleteDay) return 'rebuild';
  return onCompleteDay(state, change.day, config);
}
