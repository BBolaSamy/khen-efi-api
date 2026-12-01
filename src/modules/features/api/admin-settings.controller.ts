import { Body, Controller, Get, Param, Put, Req, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Allow, IsUUID } from 'class-validator';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { CoreError } from '../../../platform/errors/core-error';
import { ChurchSettingsService } from '../application/church-settings.service';
import { isSettingKey, SETTINGS } from '../domain/settings';
import { AdminFeaturesService } from '../application/admin-features.service';
import { CHURCH_QUERY } from './admin-features.controller';

export class SettingDto {
  @ApiProperty({ example: 'min_independent_study_year' }) key!: string;
  @ApiProperty({ example: 6, description: 'Typed per key' }) value!: unknown;
}

export class SetSettingDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 6, description: 'min_independent_study_year: an integer from 1 to 18' })
  @Allow()
  value!: unknown;
}

/** The church's general settings, from the dashboard (scope admin, admin permission). */
@ApiTags('admin')
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin/settings/:key')
export class AdminSettingsController {
  constructor(
    private readonly admin: AdminFeaturesService,
    private readonly settings: ChurchSettingsService,
  ) {}

  @Get()
  @ApiOkResponse({ type: SettingDto })
  @ApiQuery(CHURCH_QUERY)
  async get(
    @Req() req: AuthRequest,
    @Param('key') key: string,
    @Query('church') church?: string,
  ): Promise<SettingDto> {
    if (!isSettingKey(key)) throw new CoreError('not_found', 'Unknown setting');
    return this.admin.asAdmin(req.auth!.accountId, 'admin.settings', church, async (tenantId) => ({
      key,
      value: await this.settings.get(tenantId, key),
    }));
  }

  /** Sets a value; it must fit the key's type (422 otherwise). The same value again is harmless. */
  @Put()
  @ApiQuery(CHURCH_QUERY)
  @ApiOkResponse({ type: SettingDto })
  async set(
    @Req() req: AuthRequest,
    @Param('key') key: string,
    @Body() body: SetSettingDto,
    @Query('church') church?: string,
  ): Promise<SettingDto> {
    if (!isSettingKey(key)) throw new CoreError('not_found', 'Unknown setting');
    return this.admin.asAdmin(
      req.auth!.accountId,
      'admin.set-setting',
      church,
      async (tenantId) => {
        if (!(await this.settings.set(tenantId, key, body.value, req.auth!.accountId))) {
          throw new CoreError('validation_failed', `${key} must be ${SETTINGS[key].rule}`, {
            fields: [{ field: 'value', problems: [`value must be ${SETTINGS[key].rule}`] }],
          });
        }
        return { key, value: await this.settings.get(tenantId, key) };
      },
    );
  }
}
