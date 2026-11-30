import { keptFastOn, metanoiasApply } from '../../../platform/time/coptic';
import type { Day } from '../../../platform/time/day';
import type { ItemRule } from './day';

/**
 * The items of a day's rule that the church's calendar keeps, whatever the rule sets (S-089,
 * as E3traf): metanoias are not asked on a Saturday or a Sunday; the fast only on a day the
 * church fasts and keeps (a season's day but Saturdays and Sundays, Holy Saturday kept, or a
 * Wednesday or Friday outside the Fifty days, the Nativity and the Theophany).
 */
export function churchDayItems<T extends ItemRule>(day: Day, items: T[]): T[] {
  return items.filter((item) => {
    if (item.calendar === 'metanoias') return metanoiasApply(day);
    if (item.calendar === 'fasts') return keptFastOn(day) !== null;
    return true;
  });
}
