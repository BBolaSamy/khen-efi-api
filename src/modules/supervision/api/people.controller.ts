import { Body, Controller, Get, Param, Put, Query, Req } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { ApiBearerAuth, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { ReadsOthersData, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { PeopleFollowService } from '../application/people-follow.service';
import {
  FollowerDayDto,
  FollowerDayStatusListDto,
  FollowerMedalsDto,
  FollowerRuleDto,
  LevelDto,
  PersonSummaryDto,
  SetLevelDto,
  SetRuleDto,
  toFollowerDayDto,
  toFollowerMedalsDto,
  toFollowerRuleDto,
  toPersonSummaryDto,
} from './people.dto';

/**
 * Church Admin's Makhdoum notebook and Rule screens, by Church Admin's person id. A follower
 * reads; with set_rule he also sets the rule. No route writes on someone else's days.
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
  @ReadsOthersData()
  async summary(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
  ): Promise<PersonSummaryDto> {
    return toPersonSummaryDto(await this.people.summary(req.auth!.accountId, personRef));
  }

  /** Every day of a range: complete, marked or neither («آخر ٧ أيام»). At most 93 days. */
  @Get('days')
  @ApiQuery({ name: 'from', example: '2026-11-21' })
  @ApiQuery({ name: 'to', example: '2026-11-27' })
  @ApiOkResponse({ type: FollowerDayStatusListDto })
  @ReadsOthersData()
  async days(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ): Promise<FollowerDayStatusListDto> {
    return {
      items: await this.people.days(req.auth!.accountId, personRef, from ?? '', to ?? ''),
    };
  }

  /** The person's medals: earned with their date, locked with their progress. */
  @Get('medals')
  @ApiOkResponse({ type: FollowerMedalsDto })
  @ReadsOthersData()
  async medals(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
  ): Promise<FollowerMedalsDto> {
    return toFollowerMedalsDto(await this.people.medals(req.auth!.accountId, personRef));
  }

  /** One day, read-only. */
  @Get('days/:day')
  @ApiOkResponse({ type: FollowerDayDto })
  @ReadsOthersData()
  async day(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
    @Param('day') day: string,
  ): Promise<FollowerDayDto> {
    return toFollowerDayDto(await this.people.day(req.auth!.accountId, personRef, day));
  }

  /** The rule in force, who set it, and the items the stage offers. */
  @Get('rule')
  @ApiOkResponse({ type: FollowerRuleDto })
  @ReadsOthersData()
  async rule(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
  ): Promise<FollowerRuleDto> {
    return toFollowerRuleDto(await this.people.rule(req.auth!.accountId, personRef));
  }

  /** A new rule from a date (today or later). Needs set_rule; the owner is notified. */
  @Put('rule')
  @ApiOkResponse({ type: FollowerRuleDto })
  async setRule(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
    @Body() body: SetRuleDto,
  ): Promise<FollowerRuleDto> {
    const weekdays: { key: string; target: number }[][] = Array.from({ length: 7 }, () => []);
    const seen = new Set<number>();
    for (const w of body.weekdays) {
      if (seen.has(w.weekday)) {
        throw new CoreError('validation_failed', 'Each weekday once', {
          fields: [{ field: 'weekdays', problems: [`weekday ${w.weekday} appears twice`] }],
        });
      }
      seen.add(w.weekday);
      weekdays[w.weekday] = w.items.map((i) => ({ key: i.key, target: i.target }));
    }
    const rule = await this.people.setRule(req.auth!.accountId, personRef, {
      opId: body.op_id,
      effectiveDate: body.effective_date,
      weekdays,
    });
    return toFollowerRuleDto(rule);
  }

  /** The level and part by hand. Needs set_rule; the new part counts from tomorrow. */
  @Put('level')
  @ApiOkResponse({ type: LevelDto })
  async setLevel(
    @Req() req: AuthRequest,
    @Param('personRef') personRef: string,
    @Body() body: SetLevelDto,
  ): Promise<LevelDto> {
    const c = await this.people.setLevel(req.auth!.accountId, personRef, {
      opId: body.op_id,
      level: body.level,
      part: body.part,
    });
    return {
      level: c.level,
      part: c.part,
      level_since: c.levelSince,
      complete_days: c.completeDays,
      days_needed: c.daysNeeded,
    };
  }
}
