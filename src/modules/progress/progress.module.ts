import { Module } from '@nestjs/common';
import { ProgramsModule } from '../programs';
import { MedalsController } from './api/medals.controller';
import { MedalsService } from './application/medals.service';
import { ProgressService } from './application/progress.service';
import { TreeReminder } from './application/tree-reminder';
import { MedalRepository } from './infra/medal.repository';
import { ProgressRepository } from './infra/progress.repository';

@Module({
  imports: [ProgramsModule],
  controllers: [MedalsController],
  providers: [ProgressService, MedalsService, TreeReminder, ProgressRepository, MedalRepository],
  exports: [ProgressService, MedalsService],
})
export class ProgressModule {}
