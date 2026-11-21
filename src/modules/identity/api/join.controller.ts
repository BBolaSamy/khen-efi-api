import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { JoinService } from '../application/join.service';
import { JoinDto, JoinResultDto } from './join.dto';

@ApiTags('profiles')
@ApiBearerAuth()
@Controller('v1/profiles')
export class JoinController {
  constructor(private readonly joins: JoinService) {}

  /**
   * Links a child by the data the guardian types once: name, birth date and one phone. The
   * answer never shows a name or anything else that was not typed.
   */
  @Post('join')
  @HttpCode(200)
  @RequireScopes('profiles')
  @NoTransaction()
  @ApiOkResponse({ type: JoinResultDto })
  async join(@Req() req: AuthRequest, @Body() body: JoinDto): Promise<JoinResultDto> {
    const result = await this.joins.join(req.auth!.accountId, req.ip ?? 'unknown', {
      opId: body.op_id,
      name: body.name,
      birthDate: body.birth_date,
      phone: body.phone,
    });
    return {
      outcome: result.outcome,
      profile_id: result.profileId,
      request_id: result.requestId,
    };
  }
}
