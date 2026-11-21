import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { ClaimService } from '../application/claim.service';
import { ClaimCodeDto, ClaimCodeRequestDto, ClaimDto, ClaimedDto } from './claim.dto';

@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@Controller('v1/profiles')
export class ClaimController {
  constructor(private readonly claims: ClaimService) {}

  /** Church Admin, own profile only: a short code to open it from the makhdoum app. */
  @Post(':profileId/claim-code')
  @HttpCode(200)
  @ApiOkResponse({ type: ClaimCodeDto })
  async code(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Body() _body: ClaimCodeRequestDto,
  ): Promise<ClaimCodeDto> {
    const { code, expiresAt } = await this.claims.createCode(
      req.auth!.accountId,
      req.auth!.clientApp,
      profileId,
      req.coreScope!.tenantId!,
    );
    return { code, expires_at: expiresAt.toISOString() };
  }

  /** The makhdoum app: "I have a code". Links this account to the profile as self. */
  @Post('claim')
  @HttpCode(200)
  @NoTransaction()
  @ApiOkResponse({ type: ClaimedDto })
  async claim(@Req() req: AuthRequest, @Body() body: ClaimDto): Promise<ClaimedDto> {
    const { profileId } = await this.claims.claim(
      req.auth!.accountId,
      req.auth!.clientApp,
      req.ip ?? 'unknown',
      { opId: body.op_id, code: body.code },
    );
    return { profile_id: profileId, role: 'self' };
  }
}
