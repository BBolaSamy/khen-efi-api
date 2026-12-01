import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { InsightsService } from '../application/insights.service';
import type { TrafficSummary } from '../domain/traffic';
import { StatsQueryDto } from './admin-stats.controller';

export class TrafficDayDto {
  @ApiProperty({ example: '2026-12-01' }) day!: string;
  @ApiProperty({ example: 5230 }) requests!: number;
  @ApiProperty({ example: 41, description: 'Answers 400 to 499' }) client_errors!: number;
  @ApiProperty({ example: 0, description: 'Answers 500 to 599' }) server_errors!: number;
  @ApiProperty({ example: 38, description: 'Average time to answer, milliseconds' })
  avg_ms!: number;
}

export class TrafficAppDto {
  @ApiProperty({
    example: 'makhdoum-app',
    description: 'The session\'s client app; "integration" for the server key; "none" without',
  })
  client_app!: string;
  @ApiProperty({ example: 4100 }) requests!: number;
}

export class TrafficRouteDto {
  @ApiProperty({ example: 'POST' }) method!: string;
  @ApiProperty({
    example: '/v1/profiles/:profileId/days/:day/marks',
    description: 'The route template, never the path; "(unknown)" when no route matched',
  })
  route!: string;
  @ApiProperty({ example: 2100 }) requests!: number;
  @ApiProperty({ example: 12 }) client_errors!: number;
  @ApiProperty({ example: 0 }) server_errors!: number;
  @ApiProperty({ example: 45 }) avg_ms!: number;
}

export class TrafficDto {
  @ApiProperty({ example: '2026-11-02' }) from!: string;
  @ApiProperty({ example: '2026-12-01' }) to!: string;
  @ApiProperty({ type: [TrafficDayDto], description: 'Every day of the range, oldest first' })
  days!: TrafficDayDto[];
  @ApiProperty({ type: [TrafficAppDto], description: 'Busiest first' }) apps!: TrafficAppDto[];
  @ApiProperty({ type: [TrafficRouteDto], description: 'Busiest first, at most 50' })
  routes!: TrafficRouteDto[];
}

/** The dashboard (core-admin): the API's traffic. The server's counts; no IP, no user. */
@ApiTags('admin')
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin/traffic')
export class AdminTrafficController {
  constructor(private readonly insights: InsightsService) {}

  /**
   * Requests per Cairo day with client and server errors and the average time, per client
   * app and per route template. Counted for the whole server, kept 400 days. Default: the
   * last 30 days; at most 366. The last minute may not be in it yet.
   */
  @Get()
  @ApiOkResponse({ type: TrafficDto })
  traffic(
    @Req() req: AuthRequest,
    @Query() query: StatsQueryDto,
  ): Promise<TrafficSummary & { from: string; to: string }> {
    return this.insights.traffic(req.auth!.accountId, query);
  }
}
