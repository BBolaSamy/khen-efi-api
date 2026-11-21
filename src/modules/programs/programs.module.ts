import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { ProgramsController } from './api/programs.controller';
import { ProgramsService } from './application/programs.service';
import { ProgressNotifications } from './application/progress-notifications';
import { EnrollmentRepository } from './infra/enrollment.repository';
import { ProgramRepository } from './infra/program.repository';

@Module({
  imports: [IdentityModule],
  controllers: [ProgramsController],
  providers: [ProgramsService, ProgressNotifications, ProgramRepository, EnrollmentRepository],
  exports: [ProgramsService],
})
export class ProgramsModule {}
