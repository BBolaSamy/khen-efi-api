import { addDays, Day } from '../../../platform/time/day';

/**
 * The streak: counted days in a row (design section 8, "fixed in the engine").
 * NOT E3traf's code (its source is missing): rules assumed from section 8 and listed in
 * docs/assumptions.md. Which items count and the milestones come from the program version.
 */
export interface StreakState {
  current: number;
  longest: number;
  lastCountedDay: Day | null;
  completeDays: number;
}

export const EMPTY_STREAK: StreakState = {
  current: 0,
  longest: 0,
  lastCountedDay: null,
  completeDays: 0,
};

/** One day as progress sees it. */
export interface DayFact {
  day: Day;
  counted: boolean;
  complete: boolean;
}

export interface DayChange {
  day: Day;
  before: { counted: boolean; complete: boolean };
  after: { counted: boolean; complete: boolean };
}

export interface Milestones {
  first: number[];
  every: number;
}

/** A day counts for the streak when at least one of the counted items is marked. */
export function countsForStreak(countedItems: string[], marks: Record<string, number>): boolean {
  return countedItems.some((key) => (marks[key] ?? 0) > 0);
}

/** The whole state from every day, in any order. The reference the fast path must match. */
export function rebuildStreak(facts: DayFact[]): StreakState {
  const sorted = [...facts].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  let state = { ...EMPTY_STREAK };
  for (const f of sorted) {
    if (f.complete) state.completeDays += 1;
    if (!f.counted) continue;
    const continues = state.lastCountedDay !== null && addDays(state.lastCountedDay, 1) === f.day;
    const current = continues ? state.current + 1 : 1;
    state = {
      ...state,
      current,
      longest: Math.max(state.longest, current),
      lastCountedDay: f.day,
    };
  }
  return state;
}

/**
 * The fast path for a mark on the newest day. Returns 'rebuild' whenever the change could
 * alter history the state does not keep: a day before the last counted one, or a day that
 * stops counting.
 */
export function applyDayChange(state: StreakState, change: DayChange): StreakState | 'rebuild' {
  const completeDelta = Number(change.after.complete) - Number(change.before.complete);
  const next = { ...state, completeDays: state.completeDays + completeDelta };
  if (change.before.counted === change.after.counted) return next;
  if (!change.after.counted) return 'rebuild';

  const last = state.lastCountedDay;
  if (last !== null && change.day <= last) return 'rebuild';
  const current = last !== null && addDays(last, 1) === change.day ? state.current + 1 : 1;
  return {
    ...next,
    current,
    longest: Math.max(state.longest, current),
    lastCountedDay: change.day,
  };
}

/** The streak shown today: still alive while yesterday or today counted. */
export function displayedStreak(state: StreakState, today: Day): number {
  if (state.lastCountedDay === null) return 0;
  return state.lastCountedDay >= addDays(today, -1) ? state.current : 0;
}

/** True when `n` is a milestone: one of `first`, then every `every` days after the last. */
export function isMilestone(n: number, milestones: Milestones): boolean {
  if (milestones.first.includes(n)) return true;
  const last = milestones.first.length > 0 ? Math.max(...milestones.first) : 0;
  return n > last && (n - last) % milestones.every === 0;
}

/** The milestone this change reached, if the streak grew onto one. */
export function reachedMilestone(
  before: number,
  after: number,
  milestones: Milestones,
): number | null {
  return after > before && isMilestone(after, milestones) ? after : null;
}
