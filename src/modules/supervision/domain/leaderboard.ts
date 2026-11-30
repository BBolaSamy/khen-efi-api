import { addDays, Day, lastNayrouz } from '../../../platform/time/day';

/**
 * The points board of a school year (S-086, the app design's «النقط والترتيب», owner 30
 * November 2026). Pure rules: no I/O.
 */
export type BoardPeriod = 'year' | 'month';

/** «السنة دي»: since the last Nayrouz (the school year); «الشهر ده»: since the 1st. */
export function periodRange(period: BoardPeriod, today: Day): { from: Day; to: Day } {
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  return { from: lastNayrouz(today), to: today };
}

/** The day after a range, for timestamps (a book finished on `to` counts). */
export function dayAfter(to: Day): Day {
  return addDays(to, 1);
}

/** How a name shows on the board: the first two words, as the design shows it. */
export function boardName(displayName: string): string {
  return displayName.trim().split(/\s+/).slice(0, 2).join(' ');
}

export interface PointParts {
  itemsDone: number;
  completeDays: number;
  books: number;
}

export interface PointValues {
  mark: number;
  complete_day: number;
  finished_book: number;
}

export interface ScoredParts extends PointParts {
  itemsPoints: number;
  completeDaysPoints: number;
  booksPoints: number;
  points: number;
}

export function score(parts: PointParts, values: PointValues): ScoredParts {
  const itemsPoints = parts.itemsDone * values.mark;
  const completeDaysPoints = parts.completeDays * values.complete_day;
  const booksPoints = parts.books * values.finished_book;
  return {
    ...parts,
    itemsPoints,
    completeDaysPoints,
    booksPoints,
    points: itemsPoints + completeDaysPoints + booksPoints,
  };
}

/**
 * Highest points first; equal points share a place (1, 2, 2, 4), then by name so the order
 * is stable.
 */
export function rank<T extends { points: number; name: string }>(
  rows: T[],
): (T & { rank: number })[] {
  const sorted = [...rows].sort(
    (a, b) => b.points - a.points || a.name.localeCompare(b.name, 'ar'),
  );
  let place = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r.points !== sorted[i - 1]!.points) place = i + 1;
    return { ...r, rank: place };
  });
}
