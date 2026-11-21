import { Module } from '@nestjs/common';
import { ProgressService } from './application/progress.service';
import { ProgressRepository } from './infra/progress.repository';

@Module({
  providers: [ProgressService, ProgressRepository],
  exports: [ProgressService],
})
export class ProgressModule {}
