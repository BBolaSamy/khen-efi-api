import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { ProgramsController } from './api/programs.controller';
import { ProgramsService } from './application/programs.service';
import { EnrollmentRepository } from './infra/enrollment.repository';
import { ProgramRepository } from './infra/program.repository';

@Module({
  imports: [IdentityModule],
  controllers: [ProgramsController],
  providers: [ProgramsService, ProgramRepository, EnrollmentRepository],
  exports: [ProgramsService],
})
export class ProgramsModule {}
