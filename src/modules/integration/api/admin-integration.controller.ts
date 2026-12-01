import { Controller, HttpCode, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOkResponse,
  ApiProperty,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { IntegrationRoute, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { CoreEventsService } from '../application/core-events.service';

export class PingResultDto {
  @ApiProperty({ enum: ['delivered', 'failed', 'skipped'], example: 'delivered' }) status!: string;
  @ApiProperty({ nullable: true, example: 200 }) http_status!: number | null;
  @ApiProperty({ nullable: true, example: null }) error!: string | null;
}

/**
 * Operations on the channel to Church Admin with the same server key as the integration
 * routes (S-059). The dashboard uses its own route below (S-100).
 */
@ApiTags('integration')
@ApiHeader({ name: 'X-Integration-Key', required: true })
@IntegrationRoute()
@Controller('v1/admin/integration')
export class AdminIntegrationController {
  constructor(private readonly events: CoreEventsService) {}

  /** Sends a `ping` to Church Admin's coreEvents function now, and reports what happened. */
  @Post('ping')
  @HttpCode(200)
  @ApiOkResponse({ type: PingResultDto })
  async ping(@Req() req: AuthRequest): Promise<PingResultDto> {
    const r = await this.events.ping(req.coreScope!.tenantId!);
    return { status: r.status, http_status: r.httpStatus, error: r.error };
  }
}

/** The dashboard (core-admin): the same ping with an admin session, for the admin's church. */
@ApiTags('admin')
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin/church-admin')
export class AdminChurchAdminController {
  constructor(private readonly events: CoreEventsService) {}

  /**
   * Sends a `ping` to Church Admin's coreEvents function now, and reports what happened.
   * A failure on Church Admin's side is a 200 with `status: failed`.
   */
  @Post('ping')
  @HttpCode(200)
  @ApiOkResponse({ type: PingResultDto })
  @ApiQuery({ name: 'church', required: false, description: 'Optional with one church' })
  async ping(@Req() req: AuthRequest, @Query('church') church?: string): Promise<PingResultDto> {
    const r = await this.events.pingAsAdmin(req.auth!.accountId, church);
    return { status: r.status, http_status: r.httpStatus, error: r.error };
  }
}
