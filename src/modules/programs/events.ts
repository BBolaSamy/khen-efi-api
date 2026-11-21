import { defineEvent } from '../../platform/outbox/event';

/** A profile started a program version (first enrollment or a new stage). Ids only. */
export const EnrollmentChanged = defineEvent<
  'enrollment.changed',
  { profile_id: string; program_version_id: string; stage: string }
>('enrollment.changed');
