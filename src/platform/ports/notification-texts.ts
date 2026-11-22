/**
 * Port: a notification's text from the profile's stage templates (design sections 13 and 14:
 * texts are data in `program_version`). Implemented by programs, which owns the program
 * versions; notifications, which may not import programs, resolves it at runtime.
 */
export interface NotificationTexts {
  /** The template rendered for the profile: the title is his first name. */
  compose(
    profileId: string,
    template: 'level_up' | 'medal' | 'medals' | 'encouragement' | 'link',
    params?: Record<string, string | number>,
  ): Promise<{ title: string; body: string }>;
}

export const NOTIFICATION_TEXTS = Symbol('NOTIFICATION_TEXTS');
