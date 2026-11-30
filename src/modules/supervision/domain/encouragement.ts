import { addDays, daysBetween, type Day } from '../../../platform/time/day';

/**
 * When a follower should send encouragement (design section 9, `needs_encouragement`).
 * E3traf's followup.ts is not in docs/reference/e3traf, so the rule is assumed (assumption
 * 111) and its numbers are data, to be replaced by the owner's.
 */
export interface EncouragementConfig {
  /** No mark for this many days in a row, today included. */
  quietDays: number;
  /** Fewer complete days than this share of the closed days of the last 7. */
  minCompleteShare: number;
}

export const DEFAULT_ENCOURAGEMENT: EncouragementConfig = { quietDays: 3, minCompleteShare: 0.4 };

/** One day of a person, as daily_summary keeps it. `complete` is judged on his own rule. */
export interface SummaryDay {
  day: Day;
  marked: boolean;
  complete: boolean;
  closed: boolean;
}

export interface FollowedState {
  /** Nobody opens the profile yet: there is no one to encourage in the app. */
  linked: boolean;
  /** The last 7 days (today and the 6 before), any order, missing days allowed. */
  days: readonly SummaryDay[];
  treeThirsty: boolean;
}

export function lastSevenDays(today: Day): Day[] {
  return Array.from({ length: 7 }, (_, i) => addDays(today, -i));
}

export function completeDaysIn(days: readonly SummaryDay[], today: Day): number {
  const window = new Set(lastSevenDays(today));
  return days.filter((d) => window.has(d.day) && d.complete).length;
}

export function needsEncouragement(
  state: FollowedState,
  today: Day,
  config: EncouragementConfig = DEFAULT_ENCOURAGEMENT,
): boolean {
  if (!state.linked) return false;
  const byDay = new Map(state.days.map((d) => [d.day, d]));
  const quiet = lastSevenDays(today)
    .slice(0, config.quietDays)
    .every((day) => !byDay.get(day)?.marked);
  if (quiet) return true;
  if (state.treeThirsty) return true;
  const closed = lastSevenDays(today).filter((day) => byDay.get(day)?.closed);
  if (closed.length === 0) return false;
  const complete = closed.filter((day) => byDay.get(day)?.complete).length;
  return complete / closed.length < config.minCompleteShare;
}

/**
 * The servant's digest counts those past this many days without communion or without
 * confession (design section 8, "Confession and communion"). E3traf's periods "can be set per
 * stage"; until a stage sets one, this (assumption 208).
 */
export const SACRAMENT_FOLLOW_UP_DAYS = 30;

/**
 * Past the period: the latest communion or the latest confession is more than `days` days
 * old. A person with no date recorded is not counted: nothing is known (assumption 208).
 */
export function pastSacramentPeriod(
  last: { communion: Day | null; confession: Day | null },
  today: Day,
  days: number = SACRAMENT_FOLLOW_UP_DAYS,
): boolean {
  const old = (d: Day | null) => d !== null && daysBetween(d, today) > days;
  return old(last.communion) || old(last.confession);
}
