import { Controller, Get, Param, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { cairoToday } from '../../../shared/day';
import { FollowUpService } from '../application/follow-up.service';
import { CohortListDto, CohortSummaryDto, toCohortDto, toMemberSummaryDto } from './cohorts.dto';

/** Church Admin's Class follow-up: progress only, never personal writings. */
@ApiTags('supervision')
@ApiBearerAuth()
@RequireScopes('supervision')
@NoTransaction()
@Controller('v1/cohorts')
export class CohortsController {
  constructor(private readonly followUp: FollowUpService) {}

  /** The cohorts the caller may follow. Show the Notebook button only for these. */
  @Get()
  @ApiOkResponse({ type: CohortListDto })
  async list(@Req() req: AuthRequest): Promise<CohortListDto> {
    const items = await this.followUp.cohorts(req.auth!.accountId);
    return { items: items.map(toCohortDto), next_cursor: null };
  }

  /** Each member the caller may follow: marked today, the last 7 days, streak, level. */
  @Get(':cohortId/summary')
  @ApiOkResponse({ type: CohortSummaryDto })
  async summary(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
  ): Promise<CohortSummaryDto> {
    const items = await this.followUp.cohortSummary(req.auth!.accountId, cohortId);
    return { cohort_id: cohortId, day: cairoToday(), items: items.map(toMemberSummaryDto) };
  }
}
