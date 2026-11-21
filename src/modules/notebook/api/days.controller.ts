import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NotebookService } from '../application/notebook.service';
import { DayDto, toDayDto } from './day.dto';

@ApiTags('notebook')
@ApiBearerAuth()
@RequireScopes('notebook')
@Controller('v1/profiles/:profileId/days')
export class DaysController {
  constructor(private readonly notebook: NotebookService) {}

  /** A day with no marks still returns every item at 0. A future day is refused. */
  @Get(':day')
  @ApiParam({ name: 'day', example: '2026-11-21', description: 'YYYY-MM-DD in Africa/Cairo' })
  @ApiOkResponse({ type: DayDto })
  async read(@Param('profileId') profileId: string, @Param('day') day: string): Promise<DayDto> {
    return toDayDto(await this.notebook.readDay(profileId, day));
  }
}
