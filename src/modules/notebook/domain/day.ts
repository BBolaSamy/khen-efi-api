import { cairoToday, Day } from '../../../platform/time/day';

/** An item of the rule in force for a day (structurally a program item). */
export interface ItemRule {
  key: string;
  type: 'check' | 'count';
  target: number;
  core: boolean;
  /** Days the church's calendar decides (S-089): see churchDayItems. */
  calendar?: 'metanoias' | 'fasts';
}

export type Marks = Record<string, number>;

export interface DayItem extends ItemRule {
  value: number;
}

/** Every item of the rule, with its value; an unmarked item is 0. */
export function dayItems(rule: ItemRule[], marks: Marks): DayItem[] {
  return rule.map((item) => ({ ...item, value: marks[item.key] ?? 0 }));
}

/**
 * The one definition of a complete day, from that day's rule (its weekday's items):
 * every core item has reached its target. A day whose rule has no core item is complete
 * when every item has; a day with no item at all is never complete.
 * Nothing else in the code decides completeness (a unit test checks).
 */
export function isDayComplete(rule: ItemRule[], marks: Marks): boolean {
  if (rule.length === 0) return false;
  const core = rule.filter((i) => i.core);
  const decisive = core.length > 0 ? core : rule;
  return decisive.every((i) => (marks[i.key] ?? 0) >= i.target);
}

/** How many items of the day's rule reached their target: the day's marks for points (S-086). */
export function itemsDone(rule: ItemRule[], marks: Marks): number {
  return rule.filter((item) => (marks[item.key] ?? 0) >= item.target).length;
}

/** The day is marked: some item still has a value above 0 (a mark taken back to 0 is not). */
export function isMarked(marks: Marks): boolean {
  return Object.values(marks).some((v) => v > 0);
}

/** The items of the day's rule still below their target: what a reminder may ask for. */
export function openItems(rule: ItemRule[], marks: Marks): ItemRule[] {
  return rule.filter((item) => (marks[item.key] ?? 0) < item.target);
}

export type DayKind = 'future' | 'today' | 'past';

export function dayKind(day: Day, today: Day): DayKind {
  if (day > today) return 'future';
  return day === today ? 'today' : 'past';
}

/** A day can be marked from `earliest` (the end of the grace window) through today. */
export function isEditable(day: Day, today: Day, earliest: Day = today): boolean {
  return day <= today && day >= earliest;
}

/**
 * The first day still open at `now`: a day stays open for `graceHours` after it ends
 * (midnight in Cairo). With 24 hours, yesterday is open all of today.
 */
export function earliestEditable(now: Date, graceHours: number): Day {
  return cairoToday(new Date(now.getTime() - graceHours * 3_600_000));
}

/** A mark above the item's target counts as the target. Negative values never get here. */
export function capValue(item: ItemRule, value: number): number {
  return Math.min(value, item.target);
}

/** The marks after setting one item, and whether that day is now complete. */
export function applyMark(
  rule: ItemRule[],
  marks: Marks,
  key: string,
  value: number,
): { marks: Marks; complete: boolean; value: number } | null {
  const item = rule.find((i) => i.key === key);
  if (!item) return null;
  const capped = capValue(item, value);
  const next = { ...marks, [key]: capped };
  return { marks: next, complete: isDayComplete(rule, next), value: capped };
}
