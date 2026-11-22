import { addDays, Day, isDay } from '../../../platform/time/day';

export type SacramentKind = 'confession' | 'communion';

/** How far back a communion may be recorded (design section 8). */
export const COMMUNION_WINDOW_DAYS = 90;

/**
 * Why a date cannot be recorded, or null when it can. Communion: any day from 90 days ago
 * to today. Confession: today only.
 */
export function sacramentDateProblem(kind: SacramentKind, date: string, today: Day): string | null {
  if (!isDay(date)) return 'date must be a real date, YYYY-MM-DD';
  if (date > today) return 'date is in the future';
  if (kind === 'confession') return date === today ? null : 'a confession is recorded on its day';
  const earliest = addDays(today, -COMMUNION_WINDOW_DAYS);
  return date >= earliest ? null : `a communion is recorded within ${COMMUNION_WINDOW_DAYS} days`;
}

/** The latest date of a kind, from any source. */
export function lastDate(
  dates: { kind: SacramentKind; date: Day }[],
  kind: SacramentKind,
): Day | null {
  return dates
    .filter((d) => d.kind === kind)
    .reduce<Day | null>(
      (latest, d) => (latest === null || d.date > latest ? d.date : latest),
      null,
    );
}

/** Which Sunday reminders a profile is due (design section 8, "Reminders"). */
export function sundayRemindersDue(
  sunday: Day,
  dates: { kind: SacramentKind; date: Day }[],
  periods: { communion_days: number; confession_days: number },
): SacramentKind[] {
  const due: SacramentKind[] = [];
  const since = (days: number) => addDays(sunday, -(days - 1));
  const lastCommunion = lastDate(dates, 'communion');
  if (lastCommunion === null || lastCommunion < since(periods.communion_days))
    due.push('communion');
  const firstSundayOfMonth = Number(sunday.slice(8, 10)) <= 7;
  const lastConfession = lastDate(dates, 'confession');
  if (
    firstSundayOfMonth &&
    (lastConfession === null || lastConfession < since(periods.confession_days))
  ) {
    due.push('confession');
  }
  return due;
}
