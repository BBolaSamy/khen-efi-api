import { Day } from '../../../shared/day';

/** An item of the rule in force for a day (structurally a program item). */
export interface ItemRule {
  key: string;
  type: 'check' | 'count';
  target: number;
  core: boolean;
}

export type Marks = Record<string, number>;

export interface DayItem extends ItemRule {
  value: number;
}

/** Every item of the rule, with its value; an unmarked item is 0. */
export function dayItems(rule: ItemRule[], marks: Marks): DayItem[] {
  return rule.map((item) => ({ ...item, value: marks[item.key] ?? 0 }));
}

/** The one definition of a complete day: every core item has reached its target. */
export function isDayComplete(rule: ItemRule[], marks: Marks): boolean {
  return rule.filter((i) => i.core).every((i) => (marks[i.key] ?? 0) >= i.target);
}

export type DayKind = 'future' | 'today' | 'past';

export function dayKind(day: Day, today: Day): DayKind {
  if (day > today) return 'future';
  return day === today ? 'today' : 'past';
}

/** Only today can be marked for now; late marks within a grace period come with S-025. */
export function isEditable(day: Day, today: Day): boolean {
  return dayKind(day, today) === 'today';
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
