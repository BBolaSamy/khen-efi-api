import { Module, OnModuleInit } from '@nestjs/common';
import { logger } from '../../platform/logging/logger';
import { Outbox } from '../../platform/outbox/outbox';
import { ExampleController } from './api/example.controller';
import { ExampleService } from './application/example.service';
import { ExampleGreeted } from './events';
import { ExampleRepository } from './infra/example.repository';

@Module({
  controllers: [ExampleController],
  providers: [ExampleService, ExampleRepository],
  exports: [ExampleService],
})
export class ExampleModule implements OnModuleInit {
  constructor(private readonly outbox: Outbox) {}

  /** A module registers its own handlers; platform knows no module. */
  onModuleInit(): void {
    this.outbox.on(ExampleGreeted, 'example.log-greeting', (event) => {
      logger.debug({ length: event.payload.length }, 'example greeted');
      return Promise.resolve();
    });
  }
}
