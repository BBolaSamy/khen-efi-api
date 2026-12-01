import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { NotebookModule } from '../notebook';
import { ProgramsModule } from '../programs';
import { ProgressModule } from '../progress';
import { SupervisionModule } from '../supervision';
import { AdminPeopleController } from './api/admin-people.controller';
import { AdminStatsController } from './api/admin-stats.controller';
import { InsightsService } from './application/insights.service';

/**
 * The dashboard's read-only numbers and lists (S-101): it reads other modules only through
 * their services and owns no table of theirs.
 */
@Module({
  imports: [IdentityModule, ProgramsModule, NotebookModule, ProgressModule, SupervisionModule],
  controllers: [AdminStatsController, AdminPeopleController],
  providers: [InsightsService],
  exports: [InsightsService],
})
export class InsightsModule {}
