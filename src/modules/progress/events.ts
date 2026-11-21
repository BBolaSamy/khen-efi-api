import { defineEvent } from '../../platform/outbox/event';

/** A profile reached a new part or level (at the nightly close). Ids and numbers only. */
export const LevelUp = defineEvent<
  'level.up',
  { profile_id: string; level: number; part: number; from_level: number; from_part: number }
>('level.up');
