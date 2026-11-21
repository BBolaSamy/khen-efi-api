import { defineEvent } from '../../platform/outbox/event';

/** A mark was accepted (S-015). Ids and facts only, never the value of a writing. */
export const DayMarked = defineEvent<
  'day.marked',
  { profile_id: string; day: string; item: string; value: number; complete: boolean }
>('day.marked');
