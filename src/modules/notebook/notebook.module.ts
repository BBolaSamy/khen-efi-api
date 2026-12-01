import { Module, OnModuleInit } from '@nestjs/common';
import { IdentityModule, LinkRejected, IdentityService } from '../identity';
import { EnrollmentChanged } from '../programs';
import { Outbox } from '../../platform/outbox/outbox';
import { ProgramsModule } from '../programs';
import { ProgressModule } from '../progress';
import { DaysController } from './api/days.controller';
import { ProgressController } from './api/progress.controller';
import { RuleController } from './api/rule.controller';
import { SacramentsController } from './api/sacraments.controller';
import { FollowerReads } from './application/follower-reads';
import { NightlyClose } from './application/nightly-close';
import { NOTEBOOK_READER } from '../../platform/ports/notebook-reader';
import { NOTEBOOK_RULES } from '../../platform/ports/notebook-rules';
import { NOTEBOOK_STATS } from '../../platform/ports/notebook-stats';
import { OPEN_ITEMS } from '../../platform/ports/item-reminders';
import { OpenItems } from './application/open-items';
import { NotebookService } from './application/notebook.service';
import { SacramentsService } from './application/sacraments.service';
import { SundayReminders } from './application/sunday-reminders';
import { NotebookAdminCountsRepository } from './infra/admin-counts.repository';
import { DayLogRepository } from './infra/day-log.repository';
import { MarkEventRepository } from './infra/mark-event.repository';
import { RuleVersionRepository } from './infra/rule-version.repository';
import { SacramentRepository } from './infra/sacrament.repository';

@Module({
  imports: [IdentityModule, ProgramsModule, ProgressModule],
  controllers: [DaysController, RuleController, ProgressController, SacramentsController],
  providers: [
    NotebookService,
    FollowerReads,
    { provide: NOTEBOOK_READER, useExisting: FollowerReads },
    { provide: NOTEBOOK_RULES, useExisting: FollowerReads },
    { provide: NOTEBOOK_STATS, useExisting: NotebookService },
    OpenItems,
    { provide: OPEN_ITEMS, useExisting: OpenItems },
    NightlyClose,
    SacramentsService,
    SundayReminders,
    SacramentRepository,
    DayLogRepository,
    MarkEventRepository,
    RuleVersionRepository,
    NotebookAdminCountsRepository,
  ],
  exports: [NotebookService, NOTEBOOK_READER, NOTEBOOK_RULES, NOTEBOOK_STATS, OPEN_ITEMS],
})
export class NotebookModule implements OnModuleInit {
  constructor(
    private readonly identity: IdentityService,
    private readonly notebook: NotebookService,
    private readonly outbox: Outbox,
  ) {}

  /** Linking at once is only allowed on a profile with no marks or sacrament dates. */
  onModuleInit(): void {
    this.identity.registerDataProbe('notebook', (id) => this.notebook.hasData(id));
    this.identity.registerEraser('notebook', (id) => this.notebook.erase(id));
    this.outbox.on(EnrollmentChanged, 'notebook.rule-fits-stage', async (event) => {
      await this.notebook.endRuleForeignToProgram(event.tenantId!, event.payload.profile_id);
    });
    this.outbox.on(LinkRejected, 'notebook.forget-rejected-link', async (event) => {
      const { profile_id, since } = event.payload;
      await this.notebook.forgetSince(event.tenantId!, profile_id, new Date(since));
    });
  }
}
