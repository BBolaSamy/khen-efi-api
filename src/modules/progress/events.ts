import { defineEvent } from '../../platform/outbox/event';

/** A profile reached a new part or level (at the nightly close). Ids and numbers only. */
export const LevelUp = defineEvent<
  'level.up',
  { profile_id: string; level: number; part: number; from_level: number; from_part: number }
>('level.up');

/** The nightly close handled a profile's day. Followers' summaries listen (S-056). */
export const DayClosed = defineEvent<
  'day.closed',
  { profile_id: string; day: string; complete: boolean }
>('day.closed');

/** A medal was awarded (after day.marked or day.closed). Ids only. */
export const MedalAwarded = defineEvent<
  'medal.awarded',
  { profile_id: string; medal_key: string; awarded_on: string }
>('medal.awarded');

/**
 * Subscription to notebook's `day.marked` (notebook/events.ts). progress cannot import
 * notebook (notebook depends on progress), so it declares only the field it reads.
 */
export const DayMarkedNotice = defineEvent<'day.marked', { profile_id: string; day: string }>(
  'day.marked',
);
