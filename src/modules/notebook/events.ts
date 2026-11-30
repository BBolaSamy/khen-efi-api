import { defineEvent } from '../../platform/outbox/event';

/** A mark was accepted (S-015). Ids and facts only, never the value of a writing. */
export const DayMarked = defineEvent<
  'day.marked',
  { profile_id: string; day: string; item: string; value: number; complete: boolean }
>('day.marked');

/**
 * The days a rejected link had written were deleted (design section 7: "the marks of that
 * period are deleted"). supervision unmarks them in its daily summaries.
 */
export const DaysForgotten = defineEvent<'days.forgotten', { profile_id: string; days: string[] }>(
  'days.forgotten',
);

/** A confession or communion date was recorded. integration sends it to Church Admin (S-060). */
export const SacramentRecorded = defineEvent<
  'sacrament.recorded',
  {
    profile_id: string;
    kind: 'confession' | 'communion';
    date: string;
    source: 'self' | 'church_admin';
  }
>('sacrament.recorded');
