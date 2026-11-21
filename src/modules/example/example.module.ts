import { Module } from '@nestjs/common';
import { ExampleController } from './api/example.controller';
import { ExampleService } from './application/example.service';
import { ExampleRepository } from './infra/example.repository';

@Module({
  controllers: [ExampleController],
  providers: [ExampleService, ExampleRepository],
  exports: [ExampleService],
})
export class ExampleModule {}
