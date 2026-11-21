import { Module, OnModuleInit } from '@nestjs/common';
import { IdentityModule, ProfilesService } from '../identity';
import { ProgramsModule } from '../programs';
import { ProgressModule } from '../progress';
import { DaysController } from './api/days.controller';
import { ProgressController } from './api/progress.controller';
import { RuleController } from './api/rule.controller';
import { SacramentsController } from './api/sacraments.controller';
import { NightlyClose } from './application/nightly-close';
import { NotebookService } from './application/notebook.service';
import { SacramentsService } from './application/sacraments.service';
import { SundayReminders } from './application/sunday-reminders';
import { DayLogRepository } from './infra/day-log.repository';
import { MarkEventRepository } from './infra/mark-event.repository';
import { RuleVersionRepository } from './infra/rule-version.repository';
import { SacramentRepository } from './infra/sacrament.repository';

@Module({
  imports: [IdentityModule, ProgramsModule, ProgressModule],
  controllers: [DaysController, RuleController, ProgressController, SacramentsController],
  providers: [
    NotebookService,
    NightlyClose,
    SacramentsService,
    SundayReminders,
    SacramentRepository,
    DayLogRepository,
    MarkEventRepository,
    RuleVersionRepository,
  ],
  exports: [NotebookService],
})
export class NotebookModule implements OnModuleInit {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly notebook: NotebookService,
  ) {}

  /** Linking at once is only allowed on a profile with no marks or sacrament dates. */
  onModuleInit(): void {
    this.profiles.registerDataProbe('notebook', (id) => this.notebook.hasData(id));
  }
}
