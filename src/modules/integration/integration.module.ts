import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { ProgramsModule } from '../programs';
import { SupervisionModule } from '../supervision';
import { IntegrationController } from './api/integration.controller';
import { IntegrationService } from './application/integration.service';
import { PendingRepository } from './infra/pending.repository';
import { SyncStateRepository } from './infra/sync-state.repository';

@Module({
  imports: [IdentityModule, ProgramsModule, SupervisionModule],
  controllers: [IntegrationController],
  providers: [IntegrationService, SyncStateRepository, PendingRepository],
  exports: [IntegrationService],
})
export class IntegrationModule {}
