import { defineEvent } from '../../platform/outbox/event';

/** A feature was turned on or off for a church, a stage or a service (S-072). */
export const FeatureChanged = defineEvent<
  'feature.changed',
  { scope: string; scope_ref: string; feature_key: string; enabled: boolean }
>('feature.changed');
