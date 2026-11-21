import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { FeatureKey, RequireScopes } from '../../../platform/auth/decorators';
import { NotebookService } from '../application/notebook.service';
import { DayProgressDto, toProgressDto } from './day.dto';

@ApiTags('progress')
@ApiBearerAuth()
@RequireScopes('notebook')
@FeatureKey('notebook')
@Controller('v1/profiles/:profileId/progress')
export class ProgressController {
  constructor(private readonly notebook: NotebookService) {}

  /** Streak, level, part, complete days and the tree: the progress block of today's day. */
  @Get()
  @ApiOkResponse({ type: DayProgressDto })
  async read(@Param('profileId') profileId: string): Promise<DayProgressDto> {
    return toProgressDto(await this.notebook.readProgress(profileId));
  }
}
