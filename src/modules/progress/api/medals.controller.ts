import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { FeatureKey, RequireScopes } from '../../../platform/auth/decorators';
import { MedalsService } from '../application/medals.service';
import { MedalsDto, toMedalsDto } from './medals.dto';

@ApiTags('progress')
@ApiBearerAuth()
@RequireScopes('notebook')
@FeatureKey('notebook')
@Controller('v1/profiles/:profileId/medals')
export class MedalsController {
  constructor(private readonly medals: MedalsService) {}

  /** Earned medals with their date, and locked ones with what earns them. */
  @Get()
  @ApiOkResponse({ type: MedalsDto })
  async list(@Param('profileId') profileId: string): Promise<MedalsDto> {
    return toMedalsDto(await this.medals.list(profileId));
  }
}
