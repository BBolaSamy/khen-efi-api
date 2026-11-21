import { Module } from '@nestjs/common';
import { ProgramsModule } from '../programs';
import { ProgressService } from './application/progress.service';
import { ProgressRepository } from './infra/progress.repository';

@Module({
  imports: [ProgramsModule],
  providers: [ProgressService, ProgressRepository],
  exports: [ProgressService],
})
export class ProgressModule {}
