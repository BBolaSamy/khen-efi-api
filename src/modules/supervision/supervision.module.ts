import { ProfileAboutController } from './api/profile-about.controller';
import { ProfileAboutService } from './application/profile-about.service';
import { EditReviewsController } from './api/edit-reviews.controller';
import { EditReviewsService } from './application/edit-reviews.service';
import {
  ProfileLeaderboardController,
  ServantLeaderboardController,
} from './api/leaderboard.controller';
import { LeaderboardService } from './application/leaderboard.service';
import { Module, OnModuleInit } from '@nestjs/common';
import { IdentityModule, IdentityService } from '../identity';
import { ProgressModule } from '../progress';
import { CohortsController } from './api/cohorts.controller';
import { FollowersController } from './api/followers.controller';
import { PeopleController } from './api/people.controller';
import { FollowersService } from './application/followers.service';
import { AccessLogRepository } from './infra/access-log.repository';
import { PeopleFollowService } from './application/people-follow.service';
import { FollowUpService } from './application/follow-up.service';
import { ServantAccess } from './application/servant-access';
import { DailySummaryRepository } from './infra/daily-summary.repository';
import { EncouragementOpRepository } from './infra/encouragement-op.repository';
import { LinkRequestsController } from './api/link-requests.controller';
import { LinkRequestsService } from './application/link-requests.service';
import { SupervisionService } from './application/supervision.service';
import { SupervisionRepository } from './infra/supervision.repository';

@Module({
  imports: [IdentityModule, ProgressModule],
  controllers: [
    LinkRequestsController,
    CohortsController,
    PeopleController,
    FollowersController,
    ProfileAboutController,
    EditReviewsController,
    ProfileLeaderboardController,
    ServantLeaderboardController,
  ],
  providers: [
    SupervisionService,
    ServantAccess,
    LinkRequestsService,
    FollowUpService,
    PeopleFollowService,
    FollowersService,
    ProfileAboutService,
    EditReviewsService,
    LeaderboardService,
    AccessLogRepository,
    SupervisionRepository,
    DailySummaryRepository,
    EncouragementOpRepository,
  ],
  exports: [SupervisionService],
})
export class SupervisionModule implements OnModuleInit {
  constructor(
    private readonly identity: IdentityService,
    private readonly repo: SupervisionRepository,
    private readonly summaries: DailySummaryRepository,
  ) {}

  /** A class invite limits matching to the cohort's members (S-035). */
  onModuleInit(): void {
    // S-075: the follow-up summary of a profile goes with its data; access_log stays.
    this.identity.registerEraser('supervision', async (profileId) => ({
      daily_summaries: await this.summaries.eraseAll(profileId),
    }));
    this.identity.registerCohortMembers(async (cohortId) =>
      this.repo.membersOf(await this.repo.subtree(cohortId)),
    );
  }
}
