import { addDays, Day, daysBetween } from './day';

/**
 * The Coptic calendar, its feasts and its fasts, calculated on the server exactly as E3traf
 * calculates them (S-089, owner 30 November 2026). Ported rule by rule from E3traf's app
 * (`coptic_calendar.dart`, `fasts.dart`, `models.dart`) and server (`common.ts`, `badges.ts`,
 * `law.ts`) of commit 8209f87; the day-by-day results of 2026 and 2027 E3traf published are a
 * test fixture. Valid 1900-2099 (the Julian calendar is 13 days behind the Gregorian). Pure
 * functions on Cairo days (YYYY-MM-DD).
 */

const EPOCH = 1825030; // 1 Tout of year 1 of the Martyrs, as a Julian Day Number

/** The Julian Day Number of a day. */
function jdn(day: Day): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000) + 2_440_588;
}

function copticToJdn(year: number, month: number, day: number): number {
  return EPOCH - 1 + 365 * (year - 1) + Math.floor(year / 4) + 30 * (month - 1) + day;
}

export interface CopticDate {
  year: number;
  /** 1 Tout ... 12 Misra, 13 the Nasie (5 days, 6 in a Coptic leap year, year % 4 === 3). */
  month: number;
  day: number;
}

export function toCoptic(day: Day): CopticDate {
  const j = jdn(day);
  const year = Math.floor((4 * (j - EPOCH) + 1463) / 1461);
  const month = Math.floor((j - copticToJdn(year, 1, 1)) / 30) + 1;
  return { year, month, day: j + 1 - copticToJdn(year, month, 1) };
}

function yearOf(day: Day): number {
  return Number(day.slice(0, 4));
}

/** 0 Sunday ... 6 Saturday. */
function weekday(day: Day): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** Easter (عيد القيامة): the Alexandrian computus in the Julian calendar, plus 13 days. */
export function copticEaster(year: number): Day {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const n = d + e + 114;
  const month = String(Math.floor(n / 31)).padStart(2, '0');
  const day = String((n % 31) + 1).padStart(2, '0');
  return addDays(`${year}-${month}-${day}`, 13);
}

/** How many days after its year's Easter a day is (negative before). */
export function fromEaster(day: Day): number {
  return daysBetween(copticEaster(yearOf(day)), day);
}

/** The Theophany, 11 Tobi: 19 January, or the 20th after a Coptic leap year. */
export function theophanyOn(year: number): Day {
  return `${year}-01-${toCoptic(`${year}-01-19`).day === 11 ? 19 : 20}`;
}

/** Holy Week (−7 to −1 from Easter) and the Fifty days (0 to 49). */
export type Occasion = 'pascha' | 'fifty';

export function occasionOn(day: Day): Occasion | null {
  const offset = fromEaster(day);
  if (offset >= -7 && offset < 0) return 'pascha';
  if (offset >= 0 && offset < 50) return 'fifty';
  return null;
}

/** The Lord's feasts, the Nayrouz and the two feasts of the Cross (E3traf's names). */
export type Feast =
  | 'nayrouz'
  | 'cross'
  | 'nativity'
  | 'circumcision'
  | 'theophany'
  | 'cana'
  | 'entryIntoTemple'
  | 'annunciation'
  | 'palmSunday'
  | 'covenantThursday'
  | 'easter'
  | 'thomasSunday'
  | 'ascension'
  | 'pentecost'
  | 'entryIntoEgypt'
  | 'transfiguration';

export const FEAST_NAMES: Record<Feast, string> = {
  nayrouz: 'عيد النيروز',
  cross: 'عيد الصليب',
  nativity: 'عيد الميلاد',
  circumcision: 'عيد الختان',
  theophany: 'عيد الغطاس',
  cana: 'عرس قانا الجليل',
  entryIntoTemple: 'دخول المسيح الهيكل',
  annunciation: 'عيد البشارة',
  palmSunday: 'أحد الشعانين',
  covenantThursday: 'خميس العهد',
  easter: 'عيد القيامة',
  thomasSunday: 'أحد توما',
  ascension: 'عيد الصعود',
  pentecost: 'عيد العنصرة',
  entryIntoEgypt: 'دخول المسيح أرض مصر',
  transfiguration: 'عيد التجلي',
};

const MOVABLE: Record<number, Feast> = {
  [-7]: 'palmSunday',
  [-3]: 'covenantThursday',
  0: 'easter',
  7: 'thomasSunday',
  39: 'ascension',
  49: 'pentecost',
};

/**
 * The feast kept on a day; one that moves with Easter comes first. The Nativity is 29 Kiahk,
 * 28 Kiahk after a Coptic leap year (7 January either way).
 */
export function feastOn(day: Day): Feast | null {
  const movable = MOVABLE[fromEaster(day)];
  if (movable) return movable;
  const c = toCoptic(day);
  const at = (month: number, d: number) => c.month === month && c.day === d;
  if (at(1, 1)) return 'nayrouz';
  if (at(1, 17) || at(7, 10)) return 'cross';
  if (at(4, 28) && c.year % 4 === 0) return 'nativity';
  if (at(4, 29) && c.year % 4 !== 0) return 'nativity';
  if (at(5, 6)) return 'circumcision';
  if (at(5, 11)) return 'theophany';
  if (at(5, 13)) return 'cana';
  if (at(6, 8)) return 'entryIntoTemple';
  if (at(7, 29)) return 'annunciation';
  if (at(9, 24)) return 'entryIntoEgypt';
  if (at(12, 13)) return 'transfiguration';
  return null;
}

/** E3traf's keys of the church's season fasts. */
export type FastKey = 'Epiphany' | 'Jonah' | 'Lent' | 'Apostles' | 'SaintMaryFast' | 'Christmas';

export interface Fast {
  key: FastKey;
  name: string;
  /** First and last day, inclusive. */
  from: Day;
  to: Day;
}

/** The season fasts that start in a Gregorian year (the Nativity fast ends the next January). */
export function fastsOf(year: number): Fast[] {
  const easter = copticEaster(year);
  const paramoun = addDays(theophanyOn(year), -1);
  return [
    { key: 'Epiphany', name: 'برامون الغطاس', from: paramoun, to: paramoun },
    { key: 'Jonah', name: 'صوم يونان', from: addDays(easter, -69), to: addDays(easter, -67) },
    { key: 'Lent', name: 'الصوم الكبير', from: addDays(easter, -55), to: addDays(easter, -1) },
    // From the Monday after Pentecost to the eve of the Apostles' feast (5 Abib, 12 July).
    { key: 'Apostles', name: 'صوم الرسل', from: addDays(easter, 50), to: `${year}-07-11` },
    { key: 'SaintMaryFast', name: 'صوم العذراء', from: `${year}-08-07`, to: `${year}-08-21` },
    // To the eve of the Nativity; it does not move after a Coptic leap year.
    { key: 'Christmas', name: 'صوم الميلاد', from: `${year}-11-25`, to: `${year + 1}-01-06` },
  ];
}

/** The season fast a day falls in. */
export function churchFastOn(day: Day): Fast | null {
  for (const year of [yearOf(day) - 1, yearOf(day)]) {
    const f = fastsOf(year).find((x) => x.from <= day && day <= x.to);
    if (f) return f;
  }
  return null;
}

/** The season fast that starts the day after, if any («بكرة يبدأ …»). */
export function fastStartingAfter(day: Day): Fast | null {
  const tomorrow = addDays(day, 1);
  for (const year of [yearOf(tomorrow) - 1, yearOf(tomorrow)]) {
    const f = fastsOf(year).find((x) => x.from === tomorrow);
    if (f) return f;
  }
  return null;
}

/** Wednesday and Friday, but in the Fifty days and on the Nativity and the Theophany. */
export function weeklyFastOn(day: Day): string | null {
  if (occasionOn(day) === 'fifty') return null;
  if (day.slice(5) === '01-07' || day === theophanyOn(yearOf(day))) return null;
  const w = weekday(day);
  return w === 3 ? 'صوم الأربعاء' : w === 5 ? 'صوم الجمعة' : null;
}

/** The church's fast on a day: its season, else Wednesday or Friday. */
export function fastOn(day: Day): string | null {
  return churchFastOn(day)?.name ?? weeklyFastOn(day);
}

/**
 * Whether an abstinence fast may fall on a day: never on a Saturday or a Sunday but Holy
 * Saturday, the eve of Easter.
 */
export function abstinenceApplies(day: Day): boolean {
  const w = weekday(day);
  if (w !== 6 && w !== 0) return true;
  return day === addDays(copticEaster(yearOf(day)), -1);
}

/** Whether a day has metanoias at all, whatever the rule sets: none on Saturdays and Sundays. */
export function metanoiasApply(day: Day): boolean {
  const w = weekday(day);
  return w !== 6 && w !== 0;
}

/** The kept days of a season fast: its days but Saturdays and Sundays, Holy Saturday kept. */
export function keptDaysOf(f: Fast): Day[] {
  const days: Day[] = [];
  for (let d = f.from; d <= f.to; d = addDays(d, 1)) if (abstinenceApplies(d)) days.push(d);
  return days;
}

/**
 * The fast kept on a day when every fast is kept whole (E3traf's keptFastOn with no father's
 * plan): a kept day of a season, else Wednesday or Friday. Null when there is none.
 */
export function keptFastOn(day: Day): { name: string; season: Fast | null } | null {
  const season = churchFastOn(day);
  if (season && abstinenceApplies(day)) return { name: season.name, season };
  const weekly = weeklyFastOn(day);
  return weekly ? { name: weekly, season: null } : null;
}
