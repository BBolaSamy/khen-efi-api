import { Module, OnModuleInit } from '@nestjs/common';
import { IdentityModule, ProfilesService } from '../identity';
import { ProgressModule } from '../progress';
import { CohortsController } from './api/cohorts.controller';
import { FollowUpService } from './application/follow-up.service';
import { ServantAccess } from './application/servant-access';
import { DailySummaryRepository } from './infra/daily-summary.repository';
import { LinkRequestsController } from './api/link-requests.controller';
import { LinkRequestsService } from './application/link-requests.service';
import { SupervisionService } from './application/supervision.service';
import { SupervisionRepository } from './infra/supervision.repository';

@Module({
  imports: [IdentityModule, ProgressModule],
  controllers: [LinkRequestsController, CohortsController],
  providers: [
    SupervisionService,
    ServantAccess,
    LinkRequestsService,
    FollowUpService,
    SupervisionRepository,
    DailySummaryRepository,
  ],
  exports: [SupervisionService],
})
export class SupervisionModule implements OnModuleInit {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly repo: SupervisionRepository,
  ) {}

  /** A class invite limits matching to the cohort's members (S-035). */
  onModuleInit(): void {
    this.profiles.registerCohortMembers(async (cohortId) =>
      this.repo.membersOf(await this.repo.subtree(cohortId)),
    );
  }
}
