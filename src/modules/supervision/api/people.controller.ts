import { Controller, Get, Param, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { PeopleFollowService } from '../application/people-follow.service';
import {
  FollowerDayDto,
  PersonSummaryDto,
  toFollowerDayDto,
  toPersonSummaryDto,
} from './people.dto';

/**
 * Church Admin's Makhdoum notebook screen, by Church Admin's person id. Read-only: there is
 * no route for a follower to write on someone else's notebook.
 */
@ApiTags('supervision')
@ApiBearerAuth()
@RequireScopes('supervision')
@NoTransaction()
@Controller('v1/people/:personRef')
export class PeopleController {
  constructor(private readonly people: PeopleFollowService) {}

  /** The summary. 404 person_not_synced: "still being prepared". linked false: not activated. */
  @Get('summary')
  @ApiOkResponse({ type: PersonSummaryDto })
  async summary(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
  ): Promise<PersonSummaryDto> {
    return toPersonSummaryDto(await this.people.summary(req.auth!.accountId, personRef));
  }

  /** One day, read-only. */
  @Get('days/:day')
  @ApiOkResponse({ type: FollowerDayDto })
  async day(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
    @Param('day') day: string,
  ): Promise<FollowerDayDto> {
    return toFollowerDayDto(await this.people.day(req.auth!.accountId, personRef, day));
  }
}
