import {
  churchFastOn,
  FastKey,
  fastStartingAfter,
  Feast,
  FEAST_NAMES,
  feastOn,
  keptDaysOf,
  weeklyFastOn,
} from '../../../platform/time/coptic';
import type { Day } from '../../../platform/time/day';

/** The days of the end of the Great Fast that are reminded: Holy Week's feasts and Easter. */
const STATIONS: Feast[] = ['palmSunday', 'covenantThursday', 'easter'];

export type FastReminder =
  | { template: 'fast_eve'; params: { fast: string }; data: { fast: FastKey } }
  | { template: 'fast_station'; params: { station: string }; data: { station: Feast } }
  | { template: 'fast_weekly'; params: Record<string, never>; data: Record<string, never> };

/**
 * The one fasting reminder of a day, if any (S-084, calendar of S-089): the eve of a season
 * fast first (one with no day kept, a paramoun on a Saturday or Sunday, has none), then Palm
 * Sunday, Covenant Thursday and Easter, then the Wednesday or Friday fast outside a season.
 */
export function fastReminderOn(day: Day): FastReminder | null {
  const starting = fastStartingAfter(day);
  if (starting && keptDaysOf(starting).length > 0) {
    return { template: 'fast_eve', params: { fast: starting.name }, data: { fast: starting.key } };
  }
  const feast = feastOn(day);
  if (feast && STATIONS.includes(feast)) {
    return {
      template: 'fast_station',
      params: { station: FEAST_NAMES[feast] },
      data: { station: feast },
    };
  }
  if (!churchFastOn(day) && weeklyFastOn(day))
    return { template: 'fast_weekly', params: {}, data: {} };
  return null;
}
