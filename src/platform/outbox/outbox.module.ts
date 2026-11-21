import { Global, Module } from '@nestjs/common';
import { Outbox } from './outbox';
import { OutboxWorker } from './outbox.worker';

@Global()
@Module({
  providers: [Outbox, OutboxWorker],
  exports: [Outbox],
})
export class OutboxModule {}
