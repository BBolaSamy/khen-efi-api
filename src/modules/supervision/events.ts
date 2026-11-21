import { defineEvent } from '../../platform/outbox/event';

/**
 * A servant encouraged a makhdoum (S-064). programs writes the text (his template, or the
 * servant's own words) and notifications delivers it. No other data than these fields.
 */
export const EncouragementRequested = defineEvent<
  'encouragement.requested',
  {
    profile_id: string;
    op_id: string;
    /** The servant's own words, or null to use the stage's encouragement template. */
    text: string | null;
    /** Who signs it, as Church Admin writes his name. */
    servant_name: string;
  }
>('encouragement.requested');
