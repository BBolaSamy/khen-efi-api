import { defineEvent } from '../../platform/outbox/event';

/** A profile was linked to its record in Church Admin (design section 5). Ids only. */
export const ProfileLinked = defineEvent<
  'profile.linked',
  { profile_id: string; person_ref: string; account_id: string }
>('profile.linked');

/**
 * A servant rejected a provisional link: the marks made since `since` were not this
 * person's. notebook deletes them and rebuilds progress (S-033).
 */
export const LinkRejected = defineEvent<
  'link.rejected',
  { profile_id: string; account_id: string; since: string }
>('link.rejected');
