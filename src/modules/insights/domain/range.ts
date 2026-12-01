import { addDays, daysBetween, isDay, type Day } from '../../../platform/time/day';

/** The longest range the dashboard asks for at once (a year and a day for leap years). */
export const MAX_RANGE_DAYS = 366;
export const DEFAULT_RANGE_DAYS = 30;

export type RangeResult =
  { ok: true; from: Day; to: Day } | { ok: false; field: 'from' | 'to'; problem: string };

/**
 * The dashboard's date range: two Cairo days, both included. Absent: the last 30 days up to
 * today. `to` may not be before `from`, and the range is at most 366 days.
 */
export function parseRange(
  from: string | undefined,
  to: string | undefined,
  today: Day,
): RangeResult {
  const end = to ?? today;
  if (!isDay(end)) return { ok: false, field: 'to', problem: 'must be a date YYYY-MM-DD' };
  const start = from ?? addDays(end, -(DEFAULT_RANGE_DAYS - 1));
  if (!isDay(start)) return { ok: false, field: 'from', problem: 'must be a date YYYY-MM-DD' };
  const span = daysBetween(start, end) + 1;
  if (span < 1) return { ok: false, field: 'to', problem: 'must not be before from' };
  if (span > MAX_RANGE_DAYS)
    return { ok: false, field: 'from', problem: `the range is at most ${MAX_RANGE_DAYS} days` };
  return { ok: true, from: start, to: end };
}

/** Every day from `from` to `to`, oldest first. */
export function daysOf(from: Day, to: Day): Day[] {
  const n = daysBetween(from, to) + 1;
  return Array.from({ length: Math.max(0, n) }, (_, i) => addDays(from, i));
}

/** One row per day of the range, each series read from its map, 0 where a day is absent. */
export function fillDays<K extends string>(
  from: Day,
  to: Day,
  series: Record<K, ReadonlyMap<Day, number>>,
): ({ day: Day } & Record<K, number>)[] {
  const keys = Object.keys(series) as K[];
  return daysOf(from, to).map((day) => {
    const row = { day } as { day: Day } & Record<K, number>;
    for (const k of keys) (row as Record<K, number>)[k] = series[k].get(day) ?? 0;
    return row;
  });
}
