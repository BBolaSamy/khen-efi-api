import { defineEvent } from '../../platform/outbox/event';

/** An inbox item was written; its push goes out after the commit. Emitted and handled here. */
export const PushRequested = defineEvent<
  'notification.push',
  { profile_id: string; inbox_item_id: string }
>('notification.push');
