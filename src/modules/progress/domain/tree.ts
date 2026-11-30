import { addDays, cairoDayStart, Day } from '../../../platform/time/day';

/**
 * The tree, by the owner's rules of 27 November 2026 ("قواعد الشجرة الجديدة"):
 *
 * - Thirty growth stages. The stage follows the complete days of the current tree and changes
 *   only when a day closes (00:00 Cairo). The first complete day plants a seed on stage 1 at
 *   once (owner); a tree that died starts again on stage 1.
 * - Thirst starts when a day closes without being complete and is counted in hours. Each stage
 *   lasts some days without water; the level is floor(hours / (days x 24) x (levels - 1)) + 1,
 *   and the tree dies when the hours reach days x 24. The state's name goes by time: thirsty in
 *   the first 24 hours (from hour 0, owner), its last day in the 24 hours before death, wilting
 *   in between. A complete day waters it at once, whatever the level. Its days are Cairo
 *   calendar days: the thirst starts and the tree dies at a midnight.
 *
 * Fruit and branches are no more (fruit is a stage); their counts stay 0 for the contract.
 * Every number comes from the program version (programs' tree-rules.ts).
 */
export interface TreeConfig {
  stages: {
    stage: number;
    name: string;
    part: number;
    parts: number;
    from_complete_days: number;
    endures_days: number;
  }[];
  thirst_levels: number;
}

export interface TreeState {
  plantedOn: Day | null;
  /** 0 before the first planting. */
  stage: number;
  /** Complete days on this tree, today's included. */
  completeDays: number;
  /** Complete days on this tree whose day has closed: the stage follows them. */
  stageDays: number;
  /** Complete days in a row up to lastCompleteDay. */
  run: number;
  lastCompleteDay: Day | null;
  /** Always 0 since the owner's rules of 27 November 2026; kept for the contract. */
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
  stageDays: 0,
  run: 0,
  lastCompleteDay: null,
  fruits: 0,
  branches: 0,
  missedInRow: 0,
  dead: false,
  treesPlanted: 0,
};

export type ThirstState = 'none' | 'watered' | 'thirsty' | 'wilting' | 'last_day' | 'dead';

export interface Thirst {
  /** 0 with no tree, 1 watered, up to `thirst_levels` (dead). */
  level: number;
  state: ThirstState;
  /** Whole hours since thirst started; 0 when watered, null with no tree or a dead one. */
  hours: number | null;
  since: Date | null;
  diesAt: Date | null;
}

type StageRule = TreeConfig['stages'][number];

const HOUR = 3_600_000;

/** The stage of a tree with this many closed complete days (a planted tree is on 1 at least). */
export function stageFor(completeDays: number, config: TreeConfig): number {
  let stage = 1;
  for (const s of config.stages) if (completeDays >= s.from_complete_days) stage = s.stage;
  return stage;
}

/** The rule of the tree's current stage, or null with no tree. */
export function stageRule(state: TreeState, config: TreeConfig): StageRule | null {
  return state.stage > 0 ? (config.stages[state.stage - 1] ?? null) : null;
}

/** A complete day: plants a seed if there is no tree or it died, and waters it at once. */
export function onCompleteDay(state: TreeState, day: Day, _config: TreeConfig): TreeState {
  const planted =
    state.plantedOn === null || state.dead
      ? { ...NO_TREE, plantedOn: day, stage: 1, treesPlanted: state.treesPlanted + 1 }
      : state;
  const continues = planted.lastCompleteDay !== null && addDays(planted.lastCompleteDay, 1) === day;
  return {
    ...planted,
    completeDays: planted.completeDays + 1,
    run: continues ? planted.run + 1 : 1,
    lastCompleteDay: day,
    missedInRow: 0,
  };
}

/**
 * The end of a day (nightly close): a complete day grows the tree to the stage of its closed
 * complete days; a missed one adds a day of thirst, and the tree dies when the thirst that
 * started at the first missed day's close reaches the days its stage lasts.
 */
export function onDayClosed(
  state: TreeState,
  day: Day,
  complete: boolean,
  config: TreeConfig,
): TreeState {
  if (state.plantedOn === null || state.dead || day < state.plantedOn) return state;
  if (complete) {
    const stageDays = state.stageDays + 1;
    return { ...state, stageDays, stage: stageFor(stageDays, config), missedInRow: 0 };
  }
  const missedInRow = state.missedInRow + 1;
  const lasts = stageRule(state, config)?.endures_days ?? Infinity;
  // Thirst starts at the close of the first missed day; `lasts` days later is the close of
  // missed day number lasts + 1.
  return { ...state, missedInRow, dead: missedInRow >= lasts + 1 };
}

/**
 * The thirst at an instant, from the stored tree and the last closed day. The thirst started
 * at the start of the day after the first missed one: closedThrough - missedInRow + 2.
 */
export function thirstOf(
  state: TreeState,
  closedThrough: Day | null,
  now: Date,
  config: TreeConfig,
): Thirst {
  const levels = config.thirst_levels;
  if (state.plantedOn === null) {
    return { level: 0, state: 'none', hours: null, since: null, diesAt: null };
  }
  if (state.dead) return { level: levels, state: 'dead', hours: null, since: null, diesAt: null };
  if (state.missedInRow === 0 || closedThrough === null) {
    return { level: 1, state: 'watered', hours: 0, since: null, diesAt: null };
  }
  // Calendar days, not 24-hour blocks: a Cairo day has 23 or 25 hours when summer time
  // starts or ends, and the death is still a midnight (design section 8, assumption 158).
  const lasts = stageRule(state, config)?.endures_days ?? 0;
  const thirstStart = addDays(closedThrough, 2 - state.missedInRow);
  const since = cairoDayStart(thirstStart);
  const diesAt = cairoDayStart(addDays(thirstStart, lasts));
  const lastsHours = (diesAt.getTime() - since.getTime()) / HOUR;
  const hours = Math.max(0, (now.getTime() - since.getTime()) / HOUR);
  if (now.getTime() >= diesAt.getTime()) {
    return { level: levels, state: 'dead', hours: Math.floor(hours), since, diesAt };
  }
  const level = Math.floor((hours / lastsHours) * (levels - 1)) + 1;
  const thirstyUntil = cairoDayStart(addDays(thirstStart, 1));
  const lastDayFrom = cairoDayStart(addDays(thirstStart, lasts - 1));
  const named: ThirstState =
    now.getTime() < thirstyUntil.getTime()
      ? 'thirsty'
      : now.getTime() >= lastDayFrom.getTime()
        ? 'last_day'
        : 'wilting';
  return { level, state: named, hours: Math.floor(hours), since, diesAt };
}

/** The tree's last day (the 24 hours before it dies): the evening tree reminder's day. */
export function isLastDay(thirst: Thirst): boolean {
  return thirst.state === 'last_day';
}

/** Thirsty in any of its named states before death. */
export function isThirsty(thirst: Thirst): boolean {
  return thirst.state === 'thirsty' || thirst.state === 'wilting' || thirst.state === 'last_day';
}

/**
 * The whole tree from history: every calendar day from the first known one, a complete day
 * waters or plants it, and each day up to `closedThrough` is closed. The reference the fast
 * path matches.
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
 * complete day waters (or plants) the tree; it grows when the day closes. Anything else (a
 * day that stops being complete, an older day) needs a rebuild.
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
