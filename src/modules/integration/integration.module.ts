import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { NotebookModule } from '../notebook';
import { NotificationsModule } from '../notifications';
import { ProgramsModule } from '../programs';
import { ProgressModule } from '../progress';
import { SupervisionModule } from '../supervision';
import {
  AdminChurchAdminController,
  AdminIntegrationController,
} from './api/admin-integration.controller';
import { IntegrationController } from './api/integration.controller';
import { CoreEventsService } from './application/core-events.service';
import { WebhookRepository } from './infra/webhook.repository';
import { ExternalEvents } from './application/external-events';
import { IntegrationService } from './application/integration.service';
import { ReconcileService } from './application/reconcile.service';
import { PersonActivation } from './application/person-activation';
import { SacramentExchange } from './application/sacrament-exchange';
import { ServantPushes } from './application/servant-pushes';
import { ReconcileRepository } from './infra/reconcile.repository';
import { PendingRepository } from './infra/pending.repository';
import { SyncStateRepository } from './infra/sync-state.repository';

@Module({
  imports: [
    IdentityModule,
    ProgramsModule,
    SupervisionModule,
    NotebookModule,
    NotificationsModule,
    ProgressModule,
  ],
  controllers: [IntegrationController, AdminIntegrationController, AdminChurchAdminController],
  providers: [
    IntegrationService,
    ReconcileService,
    CoreEventsService,
    SacramentExchange,
    PersonActivation,
    ExternalEvents,
    ServantPushes,
    WebhookRepository,
    SyncStateRepository,
    PendingRepository,
    ReconcileRepository,
  ],
  exports: [IntegrationService],
})
export class IntegrationModule {}
