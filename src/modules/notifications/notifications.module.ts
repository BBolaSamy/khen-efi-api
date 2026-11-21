import { Module, OnModuleInit } from '@nestjs/common';
import { IdentityModule, ProfilesService } from '../identity';
import { InboxController } from './api/inbox.controller';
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
    InboxRepository,
    PrefRepository,
  ],
  exports: [PushSender, NotificationsService],
})
export class NotificationsModule implements OnModuleInit {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly inbox: InboxRepository,
    private readonly prefs: PrefRepository,
  ) {}

  /** S-075: a profile's inbox and preferences go with its data. */
  onModuleInit(): void {
    this.profiles.registerEraser('notifications', async (profileId) => ({
      inbox: await this.inbox.eraseAll(profileId),
      notification_prefs: await this.prefs.eraseAll(profileId),
    }));
  }
}
