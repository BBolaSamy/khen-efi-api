import { Module } from '@nestjs/common';
import { ProgramsModule } from '../programs';
import { ProgressModule } from '../progress';
import { DaysController } from './api/days.controller';
import { ProgressController } from './api/progress.controller';
import { RuleController } from './api/rule.controller';
import { NightlyClose } from './application/nightly-close';
import { NotebookService } from './application/notebook.service';
import { DayLogRepository } from './infra/day-log.repository';
import { MarkEventRepository } from './infra/mark-event.repository';
import { RuleVersionRepository } from './infra/rule-version.repository';

@Module({
  imports: [ProgramsModule, ProgressModule],
  controllers: [DaysController, RuleController, ProgressController],
  providers: [
    NotebookService,
    NightlyClose,
    DayLogRepository,
    MarkEventRepository,
    RuleVersionRepository,
  ],
  exports: [NotebookService],
})
export class NotebookModule {}
