import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { JoinResult, JoinService } from '../application/join.service';
import { SiblingsService } from '../application/siblings.service';
import { AcceptSuggestionDto, JoinDto, JoinResultDto, SuggestionListDto } from './join.dto';

@ApiTags('profiles')
@ApiBearerAuth()
@Controller('v1/profiles')
export class JoinController {
  constructor(
    private readonly joins: JoinService,
    private readonly siblings: SiblingsService,
  ) {}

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
      choice: body.choice,
      invite: body.invite,
      role: body.role,
    });
    return toJoinResultDto(result);
  }

  /** "Is this also your child?": unlinked siblings, from the same family in Church Admin. */
  @Get('suggestions')
  @RequireScopes('profiles')
  @NoTransaction()
  @ApiOkResponse({ type: SuggestionListDto })
  async suggestions(@Req() req: AuthRequest): Promise<SuggestionListDto> {
    const items = await this.siblings.suggestions(req.auth!.accountId);
    return {
      items: items.map((s) => ({ id: s.id, first_name: s.firstName, sibling_of: s.siblingOf })),
      next_cursor: null,
    };
  }

  /** Accepts a suggestion: linked at once if he is empty, otherwise waits for the servant. */
  @Post('suggestions/:id/accept')
  @HttpCode(200)
  @RequireScopes('profiles')
  @NoTransaction()
  @ApiOkResponse({ type: JoinResultDto })
  async accept(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: AcceptSuggestionDto,
  ): Promise<JoinResultDto> {
    return toJoinResultDto(await this.siblings.accept(req.auth!.accountId, id, body.op_id));
  }
}

function toJoinResultDto(result: JoinResult): JoinResultDto {
  return {
    outcome: result.outcome,
    profile_id: result.profileId,
    request_id: result.requestId,
    choices: result.choices,
  };
}
