import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { IntegrationRoute } from '../../../platform/auth/decorators';
import { CoreEventsService } from '../application/core-events.service';

export class PingResultDto {
  @ApiProperty({ enum: ['delivered', 'failed', 'skipped'], example: 'delivered' }) status!: string;
  @ApiProperty({ nullable: true, example: 200 }) http_status!: number | null;
  @ApiProperty({ nullable: true, example: null }) error!: string | null;
}

/**
 * Operations on the channel to Church Admin. Until the dashboard's admin sign-in exists
 * (S-072), it takes the same server key as the integration routes.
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
