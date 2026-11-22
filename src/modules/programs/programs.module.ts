import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { ProgramsController } from './api/programs.controller';
import { ProgramsService } from './application/programs.service';
import { NOTIFICATION_TEXTS } from '../../platform/ports/notification-texts';
import { EnrollmentRepository } from './infra/enrollment.repository';
import { ProgramRepository } from './infra/program.repository';

@Module({
  imports: [IdentityModule],
  controllers: [ProgramsController],
  providers: [
    ProgramsService,
    // Notification texts are stage data (design section 14); notifications reads them here.
    { provide: NOTIFICATION_TEXTS, useExisting: ProgramsService },
    ProgramRepository,
    EnrollmentRepository,
  ],
  exports: [ProgramsService, NOTIFICATION_TEXTS],
})
export class ProgramsModule {}
