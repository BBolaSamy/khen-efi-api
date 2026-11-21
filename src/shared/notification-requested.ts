import { defineEvent } from '../platform/outbox/event';

/**
 * A module asks for a notification to a profile. The text is already written (programs
 * renders it from the stage's templates); notifications checks the preference, writes the
 * inbox item and pushes. A contract between modules that do not depend on each other, so it
 * lives outside both.
 */
export const NotificationRequested = defineEvent<
  'notification.requested',
  {
    profile_id: string;
    /** A notification kind of notifications/domain/kinds.ts. */
    kind: string;
    title: string;
    body: string;
    data: Record<string, string>;
    /** One notification per key and profile. */
    dedupe_key: string | null;
    /** With a dedupe key already used: replace the text with this one instead of skipping. */
    group_body: string | null;
    /**
     * For a kind sent at a time ("HH:00", Cairo): deliver only when it is the hour the profile
     * chose. A job asks every hour; the dedupe key keeps one per day.
     */
    at_hour: string | null;
  }
>('notification.requested');
