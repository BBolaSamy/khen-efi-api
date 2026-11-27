import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { CoreError } from '../../../platform/errors/core-error';
import { JoinResult, JoinService } from '../application/join.service';
import { LinkReviewService } from '../application/link-review.service';
import { SiblingsService } from '../application/siblings.service';
import {
  AcceptSuggestionDto,
  JoinDto,
  JoinRequestListDto,
  JoinResultDto,
  SuggestionListDto,
} from './join.dto';

@ApiTags('profiles')
@ApiBearerAuth()
@Controller('v1/profiles')
export class JoinController {
  constructor(
    private readonly joins: JoinService,
    private readonly siblings: SiblingsService,
    private readonly reviews: LinkReviewService,
  ) {}

  /** The account's own join requests, newest first: "your request reached your servant". */
  @Get('join-requests')
  @RequireScopes('profiles')
  @ApiOkResponse({ type: JoinRequestListDto })
  async myRequests(@Req() req: AuthRequest): Promise<JoinRequestListDto> {
    const rows = await this.reviews.ofAccount(req.auth!.accountId);
    return {
      items: rows.map((r) => ({
        id: r.id,
        state: r.state,
        source: r.source,
        profile_id: r.state === 'approved' || r.state === 'provisional' ? r.profileId : null,
        name: r.typedName,
        created_at: r.createdAt.toISOString(),
        decided_at: r.decidedAt?.toISOString() ?? null,
      })),
      next_cursor: null,
    };
  }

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
      written: writtenOf(body),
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

/** gender and study_year make the join a written profile (S-080); one without the other: 422. */
function writtenOf(body: JoinDto) {
  if (body.gender === undefined && body.study_year === undefined) {
    if (body.father_phone || body.mother_phone) {
      throw new CoreError('validation_failed', "Parents' numbers come with a written profile", {
        fields: [{ field: 'gender', problems: ['gender and study_year are required with them'] }],
      });
    }
    return undefined;
  }
  if (body.gender === undefined || body.study_year === undefined) {
    throw new CoreError('validation_failed', 'A written profile needs gender and study_year', {
      fields: [
        {
          field: body.gender === undefined ? 'gender' : 'study_year',
          problems: ['gender and study_year go together'],
        },
      ],
    });
  }
  return {
    gender: body.gender,
    studyYear: body.study_year,
    fatherPhone: body.father_phone,
    motherPhone: body.mother_phone,
  };
}

function toJoinResultDto(result: JoinResult): JoinResultDto {
  return {
    outcome: result.outcome,
    profile_id: result.profileId,
    request_id: result.requestId,
    choices: result.choices,
  };
}
