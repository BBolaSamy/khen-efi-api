import { defineEvent } from '../../platform/outbox/event';

/** A profile was linked to its record in Church Admin (design section 5). Ids only. */
export const ProfileLinked = defineEvent<
  'profile.linked',
  { profile_id: string; person_ref: string; account_id: string }
>('profile.linked');
