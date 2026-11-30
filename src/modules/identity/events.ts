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
 * Every account was unlinked from the profile because its data was deleted (S-075): it is no
 * longer opened in the app. integration tells Church Admin the person is no longer activated.
 * Ids only.
 */
export const ProfileUnlinked = defineEvent<
  'profile.unlinked',
  { profile_id: string; reason: 'data_deleted' | 'account_deleted' }
>('profile.unlinked');

/**
 * A profile written from a class link opened (S-080): supervision makes it a member of that
 * class. Ids only.
 */
export const ProfileJoinedClass = defineEvent<
  'profile.joined_class',
  { profile_id: string; cohort_id: string; request_id: string }
>('profile.joined_class');

/** A link request now waits for a servant (S-061 tells the cohort's servants). Ids only. */
export const LinkRequested = defineEvent<
  'link.requested',
  { request_id: string; profile_ids: string[] }
>('link.requested');

/** A person asked to change their data (S-083): the class servants are told. Ids only. */
export const EditRequested = defineEvent<
  'edit.requested',
  { request_id: string; profile_id: string }
>('edit.requested');

/**
 * A servant decided an edit request (S-083): the person is told; for a Church Admin person an
 * approved change is sent to Church Admin (`applied_in: church_admin`). Ids only.
 */
export const EditDecided = defineEvent<
  'edit.decided',
  {
    request_id: string;
    profile_id: string;
    state: 'approved' | 'rejected';
    applied_in: 'core' | 'church_admin' | null;
  }
>('edit.decided');
