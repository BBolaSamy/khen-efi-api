import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { NotebookModule } from '../notebook';
import { ProgramsModule } from '../programs';
import { ProgressModule } from '../progress';
import { SupervisionModule } from '../supervision';
import { AdminChurchesController } from './api/admin-churches.controller';
import { AdminPeopleController } from './api/admin-people.controller';
import { AdminStatsController } from './api/admin-stats.controller';
import { AdminTrafficController } from './api/admin-traffic.controller';
import { TrafficMiddleware } from './api/traffic.middleware';
import { InsightsService } from './application/insights.service';
import { TrafficCounter } from './application/traffic-counter';
import { RequestCountRepository } from './infra/request-count.repository';

/**
 * The dashboard's read-only numbers and lists (S-101, S-102): it reads other modules only
 * through their services and owns no table of theirs. Its one table is the API's traffic
 * (S-104), counted by a middleware on every route.
 */
@Module({
  imports: [IdentityModule, ProgramsModule, NotebookModule, ProgressModule, SupervisionModule],
  controllers: [
    AdminChurchesController,
    AdminStatsController,
    AdminPeopleController,
    AdminTrafficController,
  ],
  providers: [InsightsService, TrafficCounter, RequestCountRepository],
  exports: [InsightsService],
})
export class InsightsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TrafficMiddleware).forRoutes('*');
  }
}
