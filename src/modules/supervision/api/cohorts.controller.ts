import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { ReadsOthersData, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { cairoToday } from '../../../platform/time/day';
import { FollowUpService } from '../application/follow-up.service';
import {
  CohortListDto,
  CohortSummaryDto,
  toCohortItemDto,
  toMemberSummaryDto,
  EncourageDto,
  EncourageResultDto,
} from './cohorts.dto';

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
    return { items: items.map(toCohortItemDto), next_cursor: null };
  }

  /** Each member the caller may follow: marked today, the last 7 days, streak, level. */
  @Get(':cohortId/summary')
  @ApiOkResponse({ type: CohortSummaryDto })
  @ReadsOthersData()
  async summary(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
  ): Promise<CohortSummaryDto> {
    const items = await this.followUp.cohortSummary(req.auth!.accountId, cohortId);
    return { cohort_id: cohortId, day: cairoToday(), items: items.map(toMemberSummaryDto) };
  }

  /** Encouragement to named members or to all who need it; signed with the servant's name. */
  @Post(':cohortId/encourage')
  @HttpCode(200)
  @ApiOkResponse({ type: EncourageResultDto })
  async encourage(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
    @Body() body: EncourageDto,
  ): Promise<EncourageResultDto> {
    if ((body.person_refs === undefined) === (body.all_needing !== true)) {
      throw new CoreError('validation_failed', 'Send person_refs or all_needing', {
        fields: [{ field: 'person_refs', problems: ['send person_refs, or all_needing: true'] }],
      });
    }
    const result = await this.followUp.encourage(req.auth!.accountId, cohortId, {
      opId: body.op_id,
      personRefs: body.all_needing ? 'all_needing' : body.person_refs!,
      text: body.text ?? null,
    });
    return {
      sent: result.sent,
      skipped: result.skipped.map((s) => ({ person_ref: s.personRef, reason: s.reason })),
    };
  }
}
