import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsBoolean, IsUUID } from 'class-validator';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { CoreError } from '../../../platform/errors/core-error';
import { AdminFeaturesService } from '../application/admin-features.service';
import type { Scope } from '../domain/resolve';

export class SetFeatureDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: true, description: 'Turning off deletes nothing' })
  @IsBoolean()
  enabled!: boolean;
}

export class FeatureStateDto {
  @ApiProperty({ enum: ['church', 'stage', 'service'], example: 'service' }) scope!: string;
  @ApiProperty({
    example: '0193b1c2-…',
    description: "'' for the church; the stage; the service id",
  })
  ref!: string;
  @ApiProperty({ example: 'competitions' }) feature_key!: string;
  @ApiProperty({ example: true }) enabled!: boolean;
}

export class FeatureCellDto {
  @ApiProperty({ example: true }) enabled!: boolean;
  @ApiProperty({
    enum: ['service', 'stage', 'church', 'none'],
    example: 'church',
    description: 'The level that decided it',
  })
  source!: string;
}

export class FeatureTableRowDto {
  @ApiProperty({ enum: ['church', 'stage', 'service'] }) scope!: string;
  @ApiProperty() ref!: string;
  @ApiProperty() name!: string;
  @ApiProperty({
    type: 'object',
    additionalProperties: { $ref: '#/components/schemas/FeatureCellDto' },
    example: { notebook: { enabled: true, source: 'church' } },
  })
  features!: Record<string, FeatureCellDto>;
}

export class FeatureKeyDto {
  @ApiProperty({ example: 'notebook' }) key!: string;
  @ApiProperty({ example: 'النوتة الروحية' }) name!: string;
}

export class FeatureTableDto {
  @ApiProperty({ type: [FeatureKeyDto] }) features!: FeatureKeyDto[];
  @ApiProperty({ type: [FeatureTableRowDto] }) rows!: FeatureTableRowDto[];
}

/** The dashboard (core-admin): scope admin, and Church Admin's admin permission. */
@ApiTags('admin')
@ApiExtraModels(FeatureCellDto)
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin')
export class AdminFeaturesController {
  constructor(private readonly admin: AdminFeaturesService) {}

  /** The church, each stage and each service against every feature, with its effective state. */
  @Get('features')
  @ApiOkResponse({ type: FeatureTableDto })
  async table(@Req() req: AuthRequest): Promise<FeatureTableDto> {
    return this.admin.table(req.auth!.accountId);
  }

  @Put('church/features/:key')
  @ApiOkResponse({ type: FeatureStateDto })
  setChurch(@Req() req: AuthRequest, @Param('key') key: string, @Body() body: SetFeatureDto) {
    return this.set(req, 'church', '', key, body);
  }

  @Put('stages/:stage/features/:key')
  @ApiOkResponse({ type: FeatureStateDto })
  setStage(
    @Req() req: AuthRequest,
    @Param('stage') stage: string,
    @Param('key') key: string,
    @Body() body: SetFeatureDto,
  ) {
    return this.set(req, 'stage', stage, key, body);
  }

  /** A service's switch: beats its stage and the church. */
  @Put('cohorts/:cohortId/features/:key')
  @ApiOkResponse({ type: FeatureStateDto })
  setService(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
    @Param('key') key: string,
    @Body() body: SetFeatureDto,
  ) {
    if (!/^[0-9a-f-]{36}$/i.test(cohortId)) throw new CoreError('not_found', 'Unknown service');
    return this.set(req, 'service', cohortId, key, body);
  }

  private async set(
    req: AuthRequest,
    scope: Scope,
    ref: string,
    key: string,
    body: SetFeatureDto,
  ): Promise<FeatureStateDto> {
    const r = await this.admin.set(req.auth!.accountId, {
      scope,
      ref,
      key,
      enabled: body.enabled,
      opId: body.op_id,
    });
    return { scope: r.scope, ref: r.ref, feature_key: r.key, enabled: r.enabled };
  }
}
