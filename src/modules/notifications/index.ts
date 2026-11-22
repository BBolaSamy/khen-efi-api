// The only file other modules may import: the module, its one service (design section 5),
// its events, and the types other modules need.
export { NotificationsModule } from './notifications.module';
export { NotificationsService } from './application/notifications.service';
export type { NotifyInput } from './application/notifications.service';
export { KIND_NAMES } from './domain/kinds';
export type { Kind } from './domain/kinds';
export { PushRequested } from './events';
