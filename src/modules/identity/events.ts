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

/**
 * A link request now waits for a servant (S-061 tells the cohort's servants). Ids only.
 * cohort_ids: the class a written profile was sent to from its link (S-080), so its servants
 * hear of it even when no person matched.
 */
export const LinkRequested = defineEvent<
  'link.requested',
  { request_id: string; profile_ids: string[]; cohort_ids?: string[] }
>('link.requested');
