/**
 * A "day" is a calendar date in Africa/Cairo, written YYYY-MM-DD (CLAUDE.md rule 8).
 * Pure functions with no I/O, safe for domain code.
 */
export type Day = string;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const cairoDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's date in Cairo at the given instant. */
export function cairoToday(now: Date = new Date()): Day {
  return cairoDate.format(now);
}

/** A real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isDay(value: string): boolean {
  const m = DAY.exec(value);
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toISOString().slice(0, 10) === value;
}

export function addDays(day: Day, n: number): Day {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: Day, b: Day): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The Day as a Date at UTC midnight, for @db.Date columns. */
export function dayToDate(day: Day): Date {
  return new Date(`${day}T00:00:00Z`);
}

export function dateToDay(date: Date): Day {
  return date.toISOString().slice(0, 10);
}

/**
 * The first instant of a day in Cairo: its 00:00, or the first hour that exists when summer
 * time starts at midnight. Cairo's offsets are whole hours, so the hours around UTC midnight
 * are enough to find it.
 */
export function cairoDayStart(day: Day): Date {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`);
  for (let hoursBefore = 4; hoursBefore >= -4; hoursBefore--) {
    const t = new Date(utcMidnight - hoursBefore * 3_600_000);
    if (cairoToday(t) === day) return t;
  }
  throw new Error(`no start found for ${day}`);
}

/**
 * Nayrouz, 1 Tout, the Coptic new year, in a Gregorian year (1900-2099): 11 September, or 12
 * September after a Coptic leap year (year % 4 === 3, a Nasie of 6 days), as E3traf's Coptic
 * calendar gives it (S-089). The Coptic year that ends that day is `year - 284`. School years
 * move up then (Church Admin rolls them).
 */
export function nayrouzOn(year: number): Day {
  return `${year}-09-${(year - 284) % 4 === 3 ? '12' : '11'}`;
}

/** The next Nayrouz after `today` (today's own counts as already past). */
export function nextNayrouz(today: Day): Day {
  const year = Number(today.slice(0, 4));
  const thisYear = nayrouzOn(year);
  return today < thisYear ? thisYear : nayrouzOn(year + 1);
}

/** The last Nayrouz on or before `today`: the start of the school year (today's own counts). */
export function lastNayrouz(today: Day): Day {
  const year = Number(today.slice(0, 4));
  const thisYear = nayrouzOn(year);
  return today >= thisYear ? thisYear : nayrouzOn(year - 1);
}

/** The day the nightly close handles at this instant: yesterday in Cairo. */
export function dayToClose(now: Date = new Date()): Day {
  return addDays(cairoToday(now), -1);
}

const cairoHourFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  hourCycle: 'h23',
});

/** The Cairo hour at this instant, as "HH:00". */
export function cairoHour(now: Date = new Date()): string {
  return `${cairoHourFormat.format(now)}:00`;
}
