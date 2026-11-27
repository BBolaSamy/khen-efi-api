import { addDays, Day, daysBetween } from './day';

/**
 * The Coptic Orthodox fasts of a year (S-084, the app design's «تذكيرات الصوم»), calculated on
 * the server so a reminder can be pushed. Valid 1900-2099 (the Julian calendar is 13 days behind
 * the Gregorian). Pure functions.
 */

/** Easter (عيد القيامة): the Julian computus, moved to the Gregorian calendar. */
export function copticEaster(year: number): Day {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  const julian = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return addDays(julian, 13);
}

export type BigFast = 'jonah' | 'great_lent' | 'apostles' | 'virgin' | 'nativity';

export interface FastPeriod {
  fast: BigFast;
  /** First and last fasting day, inclusive. */
  from: Day;
  to: Day;
}

/** The big fasts that start in this Gregorian year (the nativity fast ends the next January). */
export function bigFasts(year: number): FastPeriod[] {
  const easter = copticEaster(year);
  const lent = addDays(easter, -55); // a Monday: the week of preparation, the forty days, Holy Week
  return [
    { fast: 'jonah', from: addDays(lent, -14), to: addDays(lent, -12) },
    { fast: 'great_lent', from: lent, to: addDays(easter, -1) },
    // From the Monday after Pentecost to the eve of the apostles' feast (5 Abib, 12 July).
    { fast: 'apostles', from: addDays(easter, 50), to: `${year}-07-11` },
    // 1-15 Misra.
    { fast: 'virgin', from: `${year}-08-07`, to: `${year}-08-21` },
    // 16 Hatour to 28 Kiahk: the eve of Christmas on 7 January.
    { fast: 'nativity', from: `${year}-11-25`, to: `${year + 1}-01-06` },
  ];
}

function yearOf(day: Day): number {
  return Number(day.slice(0, 4));
}

/** The big fast that day is in, if any. */
export function bigFastOn(day: Day): BigFast | null {
  for (const year of [yearOf(day) - 1, yearOf(day)]) {
    const p = bigFasts(year).find((f) => f.from <= day && day <= f.to);
    if (p) return p.fast;
  }
  return null;
}

/** The big fast that starts tomorrow, if any («بكرة يبدأ …»). */
export function bigFastStartingAfter(day: Day): BigFast | null {
  const tomorrow = addDays(day, 1);
  for (const year of [yearOf(tomorrow) - 1, yearOf(tomorrow)]) {
    const p = bigFasts(year).find((f) => f.from === tomorrow);
    if (p) return p.fast;
  }
  return null;
}

/** 0 Sunday ... 6 Saturday. */
function weekday(day: Day): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/**
 * Wednesday or Friday fast (صوم الأربعاء والجمعة): every Wednesday and Friday outside the big
 * fasts, except the fifty days from Easter to Pentecost, Christmas (7 January) and Theophany
 * (19 January).
 */
export function isWeeklyFast(day: Day): boolean {
  const w = weekday(day);
  if (w !== 3 && w !== 5) return false;
  if (bigFastOn(day) !== null) return false;
  const easter = copticEaster(yearOf(day));
  const sinceEaster = daysBetween(easter, day);
  if (sinceEaster >= 0 && sinceEaster <= 49) return false;
  const md = day.slice(5);
  return md !== '01-07' && md !== '01-19';
}

export type LentStation =
  | 'kanuz'
  | 'temptation'
  | 'prodigal_son'
  | 'samaritan'
  | 'paralytic'
  | 'blind_man'
  | 'palm_sunday'
  | 'covenant_thursday'
  | 'good_friday'
  | 'easter';

/** The stations of Great Lent, by their distance from Easter. */
const STATIONS: [LentStation, number][] = [
  ['kanuz', -49],
  ['temptation', -42],
  ['prodigal_son', -35],
  ['samaritan', -28],
  ['paralytic', -21],
  ['blind_man', -14],
  ['palm_sunday', -7],
  ['covenant_thursday', -3],
  ['good_friday', -2],
  ['easter', 0],
];

/** The station of Great Lent on that day, if any. */
export function lentStationOn(day: Day): LentStation | null {
  const offset = daysBetween(copticEaster(yearOf(day)), day);
  return STATIONS.find(([, at]) => at === offset)?.[0] ?? null;
}
