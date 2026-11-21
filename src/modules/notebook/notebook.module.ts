import { Module } from '@nestjs/common';
import { ProgramsModule } from '../programs';
import { DaysController } from './api/days.controller';
import { NotebookService } from './application/notebook.service';
import { DayLogRepository } from './infra/day-log.repository';
import { MarkEventRepository } from './infra/mark-event.repository';

@Module({
  imports: [ProgramsModule],
  controllers: [DaysController],
  providers: [NotebookService, DayLogRepository, MarkEventRepository],
  exports: [NotebookService],
})
export class NotebookModule {}
