import {
  BigFast,
  bigFastStartingAfter,
  isWeeklyFast,
  LentStation,
  lentStationOn,
} from '../../../platform/time/coptic';
import type { Day } from '../../../platform/time/day';

/** How the app and the texts name each fast and station. */
export const FAST_NAMES: Record<BigFast, string> = {
  jonah: 'صوم يونان',
  great_lent: 'الصوم الكبير',
  apostles: 'صوم الرسل',
  virgin: 'صوم العذراء',
  nativity: 'صوم الميلاد',
};

export const STATION_NAMES: Record<LentStation, string> = {
  kanuz: 'أحد الكنوز',
  temptation: 'أحد التجربة',
  prodigal_son: 'أحد الابن الضال',
  samaritan: 'أحد السامرية',
  paralytic: 'أحد المخلع',
  blind_man: 'أحد المولود أعمى',
  palm_sunday: 'أحد الشعانين',
  covenant_thursday: 'خميس العهد',
  good_friday: 'الجمعة العظيمة',
  easter: 'عيد القيامة',
};

export type FastReminder =
  | { template: 'fast_eve'; params: { fast: string }; data: { fast: BigFast } }
  | { template: 'fast_station'; params: { station: string }; data: { station: LentStation } }
  | { template: 'fast_weekly'; params: Record<string, never>; data: Record<string, never> };

/**
 * The one fasting reminder of a day, if any (S-084): the eve of a big fast first, then a
 * station of Great Lent, then the Wednesday or Friday fast.
 */
export function fastReminderOn(day: Day): FastReminder | null {
  const starting = bigFastStartingAfter(day);
  if (starting) {
    return {
      template: 'fast_eve',
      params: { fast: FAST_NAMES[starting] },
      data: { fast: starting },
    };
  }
  const station = lentStationOn(day);
  if (station) {
    return {
      template: 'fast_station',
      params: { station: STATION_NAMES[station] },
      data: { station },
    };
  }
  if (isWeeklyFast(day)) return { template: 'fast_weekly', params: {}, data: {} };
  return null;
}
