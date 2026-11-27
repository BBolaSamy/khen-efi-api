import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { FeatureKey, RequireScopes } from '../../../platform/auth/decorators';
import { NotebookService } from '../application/notebook.service';
import { DayDto, DayStatusListDto, MarkRequestDto, toDayDto } from './day.dto';

const DAY_PARAM = { name: 'day', example: '2026-11-21', description: 'YYYY-MM-DD in Africa/Cairo' };

@ApiTags('notebook')
@ApiBearerAuth()
@RequireScopes('notebook')
@FeatureKey('notebook')
@Controller('v1/profiles/:profileId/days')
export class DaysController {
  constructor(private readonly notebook: NotebookService) {}

  /** The week strip and the day map: every day of a range, complete, marked or neither. */
  @Get()
  @ApiQuery({ name: 'from', example: '2026-11-21', description: 'First day, YYYY-MM-DD Cairo' })
  @ApiQuery({ name: 'to', example: '2026-11-27', description: 'Last day; at most 93 days' })
  @ApiOkResponse({ type: DayStatusListDto })
  async range(
    @Param('profileId') profileId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ): Promise<DayStatusListDto> {
    return { items: await this.notebook.dayStatuses(profileId, from ?? '', to ?? '') };
  }

  /** A day with no marks still returns every item at 0. A future day is refused. */
  @Get(':day')
  @ApiParam(DAY_PARAM)
  @ApiOkResponse({ type: DayDto })
  async read(@Param('profileId') profileId: string, @Param('day') day: string): Promise<DayDto> {
    return toDayDto(await this.notebook.readDay(profileId, day));
  }

  @Post(':day/marks')
  @HttpCode(200)
  @ApiParam(DAY_PARAM)
  @ApiOperation({
    summary: 'Mark an item and get the updated day',
    description:
      'Sets the value of one item. Repeating the same op_id changes nothing and returns the ' +
      'first answer. 422 for an item not in that day, 409 for a day that is not editable.',
  })
  @ApiOkResponse({ type: DayDto })
  async mark(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Param('day') day: string,
    @Body() body: MarkRequestDto,
  ): Promise<DayDto> {
    const view = await this.notebook.mark(profileId, req.coreScope!.tenantId!, day, {
      opId: body.op_id,
      item: body.item,
      value: body.value,
    });
    return toDayDto(view);
  }
}
