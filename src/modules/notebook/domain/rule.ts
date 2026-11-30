import { Day } from '../../../platform/time/day';
import type { ItemRule } from './day';

/** One item of a weekday in a personal rule. Type and core come from the program. */
export interface RuleEntry {
  key: string;
  target: number;
}

/** Index 0 = Sunday ... 6 = Saturday. */
export type Weekdays = RuleEntry[][];

export interface RuleVersionData {
  id: string;
  effectiveDate: Day;
  weekdays: Weekdays;
  createdAt: Date;
}

/** The weekday of a calendar date (0 = Sunday). */
export function weekdayOf(day: Day): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/**
 * The version in force on a day: the latest effective on or before it, the most recently
 * created first when two start the same day. Null: the program's default rule applies.
 */
/**
 * The next version that starts after `day`, if any: the earliest date, and on one date the
 * latest written (the one that will be in force that day). The rule screen shows it (S-087).
 */
export function nextRuleVersion<T extends RuleVersionData>(day: Day, versions: T[]): T | null {
  let next: T | null = null;
  for (const v of versions) {
    if (v.effectiveDate <= day) continue;
    if (
      !next ||
      v.effectiveDate < next.effectiveDate ||
      (v.effectiveDate === next.effectiveDate && v.createdAt > next.createdAt)
    ) {
      next = v;
    }
  }
  return next;
}

export function ruleVersionFor<T extends RuleVersionData>(day: Day, versions: T[]): T | null {
  let best: T | null = null;
  for (const v of versions) {
    if (v.effectiveDate > day) continue;
    if (
      !best ||
      v.effectiveDate > best.effectiveDate ||
      (v.effectiveDate === best.effectiveDate && v.createdAt > best.createdAt)
    ) {
      best = v;
    }
  }
  return best;
}

/** The items of one day: the rule's entries for that weekday, typed by the program. */
export function itemsForDay(
  day: Day,
  programItems: ItemRule[],
  weekdays: Weekdays | null,
): ItemRule[] {
  if (!weekdays) return programItems;
  const byKey = new Map(programItems.map((i) => [i.key, i]));
  return (weekdays[weekdayOf(day)] ?? []).flatMap((entry) => {
    const item = byKey.get(entry.key);
    return item ? [{ ...item, target: entry.target }] : [];
  });
}

/** The program's rule written out per weekday: every item, every day, default targets. */
export function defaultWeekdays(programItems: ItemRule[]): Weekdays {
  return Array.from({ length: 7 }, () =>
    programItems.map((i) => ({ key: i.key, target: i.target })),
  );
}

/** Problems with a proposed rule; empty when it may be saved. */
export function ruleProblems(weekdays: Weekdays, programItems: ItemRule[]): string[] {
  if (!Array.isArray(weekdays) || weekdays.length !== 7) return ['a rule has 7 weekdays'];
  const byKey = new Map(programItems.map((i) => [i.key, i]));
  const problems: string[] = [];
  weekdays.forEach((entries, weekday) => {
    const seen = new Set<string>();
    for (const entry of entries) {
      const item = byKey.get(entry.key);
      if (!item) problems.push(`weekday ${weekday}: ${entry.key} is not an item of the program`);
      else if (!Number.isInteger(entry.target) || entry.target < 1) {
        problems.push(`weekday ${weekday}: ${entry.key} needs a target of at least 1`);
      } else if (item.type === 'check' && entry.target !== 1) {
        problems.push(`weekday ${weekday}: ${entry.key} is a check, its target is 1`);
      }
      if (seen.has(entry.key)) problems.push(`weekday ${weekday}: ${entry.key} appears twice`);
      seen.add(entry.key);
    }
  });
  return problems;
}
