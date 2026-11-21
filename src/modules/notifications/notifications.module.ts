import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { PushSender } from './application/push-sender';
import { PUSH_TRANSPORT, PushTransportFactory } from './infra/push-transport';

@Module({
  imports: [IdentityModule],
  providers: [
    PushTransportFactory,
    {
      provide: PUSH_TRANSPORT,
      inject: [PushTransportFactory],
      useFactory: (factory: PushTransportFactory) => factory.create(),
    },
    PushSender,
  ],
  exports: [PushSender],
})
export class NotificationsModule {}
