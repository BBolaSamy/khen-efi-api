import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { FeatureKey, RequireScopes } from '../../../platform/auth/decorators';
import { SacramentsService } from '../application/sacraments.service';
import { RecordSacramentDto, SacramentDto, toSacramentDto } from './sacraments.dto';

@ApiTags('notebook')
@ApiBearerAuth()
@RequireScopes('notebook')
@FeatureKey('notebook')
@Controller('v1/profiles/:profileId/sacraments')
export class SacramentsController {
  constructor(private readonly sacraments: SacramentsService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Record a confession or communion date',
    description:
      'Dates only. Communion: any day in the last 90 days; confession: today. Other dates 422. ' +
      'They do not change the day, the streak or the tree. Returns the last date of each kind.',
  })
  @ApiOkResponse({ type: SacramentDto })
  async record(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Body() body: RecordSacramentDto,
  ): Promise<SacramentDto> {
    const view = await this.sacraments.record(profileId, req.coreScope!.tenantId!, {
      opId: body.op_id,
      kind: body.kind,
      date: body.date,
    });
    return toSacramentDto(view);
  }
}
