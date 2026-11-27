import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { ReadsOthersData, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { CoreError } from '../../../platform/errors/core-error';
import { LinkRequestsService } from '../application/link-requests.service';
import {
  ApproveAllDto,
  ApproveDto,
  DecisionDto,
  InviteDto,
  LinkRequestDto,
  LinkRequestListDto,
  toLinkRequestDto,
} from './link-requests.dto';

/** Church Admin's Link requests screen: a servant reviews the links of his cohort. */
@ApiTags('supervision')
@ApiBearerAuth()
@RequireScopes('supervision')
@NoTransaction()
@Controller('v1')
export class LinkRequestsController {
  constructor(private readonly requests: LinkRequestsService) {}

  /** Provisional links and pending requests of the cohort: typed data next to Church Admin's. */
  @Get('cohorts/:cohortId/link-requests')
  @ApiOkResponse({ type: LinkRequestListDto })
  @ReadsOthersData()
  async list(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
  ): Promise<LinkRequestListDto> {
    const items = await this.requests.list(req.auth!.accountId, cohortId);
    return { items: items.map(toLinkRequestDto), next_cursor: null };
  }

  /** Confirms every provisional high-tier link of the cohort. */
  @Post('cohorts/:cohortId/link-requests/approve-all')
  @HttpCode(200)
  @ApiOkResponse({ type: ApproveAllDto })
  async approveAll(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
    @Body() _body: DecisionDto,
  ): Promise<ApproveAllDto> {
    return { approved: await this.requests.approveAll(req.auth!.accountId, cohortId) };
  }

  /** A class invite link: parents who open it are matched inside this cohort. */
  @Post('cohorts/:cohortId/invite')
  @HttpCode(200)
  @ApiOkResponse({ type: InviteDto })
  async invite(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
    @Body() _body: DecisionDto,
  ): Promise<InviteDto> {
    const { token, expiresAt } = await this.requests.invite(req.auth!.accountId, cohortId);
    return { token, expires_at: expiresAt.toISOString() };
  }

  /** Confirms a provisional link, or links a pending request (to the chosen person). */
  @Post('link-requests/:id/approve')
  @HttpCode(200)
  @ApiOkResponse({ type: LinkRequestDto })
  async approve(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: ApproveDto,
  ): Promise<LinkRequestDto> {
    if (body.new_profile) {
      throw new CoreError(
        'validation_failed',
        'A written profile opens at once; nothing to approve',
        {
          fields: [{ field: 'new_profile', problems: ['new_profile is no longer used'] }],
        },
      );
    }
    return toLinkRequestDto(await this.requests.approve(req.auth!.accountId, id, body.person_ref));
  }

  /** Rejects: a provisional link is removed and the marks made during it are deleted. */
  @Post('link-requests/:id/reject')
  @HttpCode(200)
  @ApiOkResponse({ type: LinkRequestDto })
  async reject(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() _body: DecisionDto,
  ): Promise<LinkRequestDto> {
    return toLinkRequestDto(await this.requests.reject(req.auth!.accountId, id));
  }
}
