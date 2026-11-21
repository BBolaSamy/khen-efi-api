import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { IntegrityController } from './integrity.controller';
import { IntegrityService } from './integrity.service';

@Module({
  controllers: [HealthController, IntegrityController],
  providers: [HealthService, IntegrityService],
})
export class HealthModule {}
