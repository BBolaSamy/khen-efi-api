import { Module, OnModuleInit } from '@nestjs/common';
import { IdentityModule, IdentityService } from '../identity';
import { InboxController } from './api/inbox.controller';
import { EventNotices } from './application/event-notices';
import { FastReminders } from './application/fast-reminders';
import { ItemReminders } from './application/item-reminders';
import { NotificationsService } from './application/notifications.service';
import { PushSender } from './application/push-sender';
import { InboxRepository } from './infra/inbox.repository';
import { PrefRepository } from './infra/pref.repository';
import { PUSH_TRANSPORT, PushTransportFactory } from './infra/push-transport';

@Module({
  imports: [IdentityModule],
  controllers: [InboxController],
  providers: [
    PushTransportFactory,
    {
      provide: PUSH_TRANSPORT,
      inject: [PushTransportFactory],
      useFactory: (factory: PushTransportFactory) => factory.create(),
    },
    PushSender,
    NotificationsService,
    EventNotices,
    ItemReminders,
    FastReminders,
    InboxRepository,
    PrefRepository,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule implements OnModuleInit {
  constructor(
    private readonly identity: IdentityService,
    private readonly inbox: InboxRepository,
    private readonly prefs: PrefRepository,
  ) {}

  /** S-075: a profile's inbox and preferences go with its data. */
  onModuleInit(): void {
    this.identity.registerEraser('notifications', async (profileId) => ({
      inbox: await this.inbox.eraseAll(profileId),
      notification_prefs: await this.prefs.eraseAll(profileId),
    }));
  }
}
