import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { ProgramsModule } from '../programs';
import { SupervisionModule } from '../supervision';
import { AdminIntegrationController } from './api/admin-integration.controller';
import { IntegrationController } from './api/integration.controller';
import { CoreEventsService } from './application/core-events.service';
import { WebhookRepository } from './infra/webhook.repository';
import { IntegrationService } from './application/integration.service';
import { ReconcileService } from './application/reconcile.service';
import { ReconcileRepository } from './infra/reconcile.repository';
import { PendingRepository } from './infra/pending.repository';
import { SyncStateRepository } from './infra/sync-state.repository';

@Module({
  imports: [IdentityModule, ProgramsModule, SupervisionModule],
  controllers: [IntegrationController, AdminIntegrationController],
  providers: [
    IntegrationService,
    ReconcileService,
    CoreEventsService,
    WebhookRepository,
    SyncStateRepository,
    PendingRepository,
    ReconcileRepository,
  ],
  exports: [IntegrationService, CoreEventsService],
})
export class IntegrationModule {}
