import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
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
export class NotificationsModule {}
