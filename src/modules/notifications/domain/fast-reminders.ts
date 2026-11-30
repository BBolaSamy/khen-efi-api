import {
  churchFastOn,
  FastKey,
  fastStartingAfter,
  FEAST_NAMES,
  fromEaster,
  keptDaysOf,
  weeklyFastOn,
} from '../../../platform/time/coptic';
import type { Day } from '../../../platform/time/day';

/**
 * The stations of the Great Fast that are reminded, by their distance from Easter (owner, 30
 * November 2026): its Sundays, Holy Week's Palm Sunday, Covenant Thursday and Good Friday, and
 * Easter. The days E3traf names keep E3traf's keys and names.
 */
const STATIONS: Record<number, { key: string; name: string }> = {
  [-49]: { key: 'kanuzSunday', name: 'أحد الكنوز' },
  [-42]: { key: 'temptationSunday', name: 'أحد التجربة' },
  [-35]: { key: 'prodigalSonSunday', name: 'أحد الابن الضال' },
  [-28]: { key: 'samaritanSunday', name: 'أحد السامرية' },
  [-21]: { key: 'paralyticSunday', name: 'أحد المخلع' },
  [-14]: { key: 'blindManSunday', name: 'أحد المولود أعمى' },
  [-7]: { key: 'palmSunday', name: FEAST_NAMES.palmSunday },
  [-3]: { key: 'covenantThursday', name: FEAST_NAMES.covenantThursday },
  [-2]: { key: 'goodFriday', name: 'الجمعة العظيمة' },
  0: { key: 'easter', name: FEAST_NAMES.easter },
};

export type FastReminder =
  | { template: 'fast_eve'; params: { fast: string }; data: { fast: FastKey } }
  | { template: 'fast_station'; params: { station: string }; data: { station: string } }
  | { template: 'fast_weekly'; params: Record<string, never>; data: Record<string, never> };

/**
 * The one fasting reminder of a day, if any (S-084, calendar of S-089): the eve of a season
 * fast first (one with no day kept, a paramoun on a Saturday or Sunday, has none), then a
 * station of the Great Fast, then the Wednesday or Friday fast outside a season.
 */
export function fastReminderOn(day: Day): FastReminder | null {
  const starting = fastStartingAfter(day);
  if (starting && keptDaysOf(starting).length > 0) {
    return { template: 'fast_eve', params: { fast: starting.name }, data: { fast: starting.key } };
  }
  const station = STATIONS[fromEaster(day)];
  if (station) {
    return {
      template: 'fast_station',
      params: { station: station.name },
      data: { station: station.key },
    };
  }
  if (!churchFastOn(day) && weeklyFastOn(day)) {
    return { template: 'fast_weekly', params: {}, data: {} };
  }
  return null;
}
