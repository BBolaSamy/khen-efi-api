import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { FeatureKey, RequireScopes } from '../../../platform/auth/decorators';
import { NotebookService } from '../application/notebook.service';
import { RuleDto, toRuleDto } from './rule.dto';

@ApiTags('notebook')
@ApiBearerAuth()
@RequireScopes('notebook')
@FeatureKey('notebook')
@Controller('v1/profiles/:profileId/rule')
export class RuleController {
  constructor(private readonly notebook: NotebookService) {}

  /** The rule in force today for each weekday, who set it and since when. Read-only here. */
  @Get()
  @ApiOkResponse({ type: RuleDto })
  async read(@Param('profileId') profileId: string): Promise<RuleDto> {
    return toRuleDto(await this.notebook.readRule(profileId));
  }
}
