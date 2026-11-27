/**
 * Port: what notifications needs of the profile's stage (design sections 13 and 14: texts and
 * reminder times are data in `program_version`). Implemented by programs, which owns the
 * program versions; notifications, which may not import programs, resolves it at runtime.
 */
export interface NotificationTexts {
  /** The template rendered for the profile: the title is his first name. */
  compose(
    profileId: string,
    template:
      | 'level_up'
      | 'medal'
      | 'medals'
      | 'encouragement'
      | 'link'
      | 'item_reminder'
      | 'edit_approved'
      | 'edit_rejected'
      | 'fast_weekly'
      | 'fast_eve'
      | 'fast_station',
    params?: Record<string, string | number>,
  ): Promise<{ title: string; body: string }>;

  /** Enrolled profiles of the current church after this id, a page at a time (system work). */
  enrolledProfileIds(after: string | null, limit: number): Promise<string[]>;

  /** Every item the profile's stage offers, with its default reminder time ("HH:00" or null). */
  reminderTimes(profileId: string): Promise<{ key: string; time: string | null }[]>;
}

export const NOTIFICATION_TEXTS = Symbol('NOTIFICATION_TEXTS');
