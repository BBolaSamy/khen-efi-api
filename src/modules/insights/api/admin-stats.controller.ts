import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { InsightsService } from '../application/insights.service';

export class StatsQueryDto {
  @ApiPropertyOptional({ example: '2026-11-02', description: 'First day (Cairo), included' })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Last day (Cairo), included' })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({ description: 'The church (GET /v1/admin/churches); optional with one' })
  @IsOptional()
  @IsString()
  church?: string;
}

export class StatsTotalsDto {
  @ApiProperty({
    example: 120,
    description: "Accounts that open at least one of the church's profiles",
  })
  accounts!: number;
  @ApiProperty({ example: 300, description: 'Active profiles of the church' }) profiles!: number;
  @ApiProperty({ example: 210, description: 'Profiles at least one account opens' })
  linked_profiles!: number;
  @ApiProperty({ example: 12, description: 'Active services, classes and groups' })
  cohorts!: number;
}

export class StatsWindowsDto {
  @ApiProperty({ example: 40, description: 'Today (Cairo)' }) day!: number;
  @ApiProperty({ example: 85, description: 'The last 7 days, today included' }) week!: number;
  @ApiProperty({ example: 150, description: 'The last 30 days, today included' }) month!: number;
}

export class StageCountDto {
  @ApiProperty({
    nullable: true,
    type: String,
    example: 'primary',
    description: 'null: no current enrollment',
  })
  stage!: string | null;
  @ApiProperty({ example: 100 }) profiles!: number;
}

export class StatsDayDto {
  @ApiProperty({ example: '2026-12-01' }) day!: string;
  @ApiProperty({ example: 30, description: 'Profiles that marked their notebook that day' })
  active_profiles!: number;
  @ApiProperty({ example: 25, description: 'Sessions started (sign-ins) by the church accounts' })
  sign_ins!: number;
  @ApiProperty({ example: 2 }) new_accounts!: number;
  @ApiProperty({ example: 3 }) new_profiles!: number;
  @ApiProperty({ example: 120, description: 'Marks sent that day' }) marks!: number;
  @ApiProperty({ example: 15, description: 'Days judged complete, by the day itself' })
  complete_days!: number;
  @ApiProperty({ example: 1, description: 'Profiles an account started to open that day' })
  joins!: number;
  @ApiProperty({ example: 2, description: 'Link requests typed in the app that day' })
  link_requests!: number;
  @ApiProperty({ example: 4, description: 'Medals awarded that day' }) medals!: number;
}

export class StatsDto {
  @ApiProperty({ example: '2026-11-02' }) from!: string;
  @ApiProperty({ example: '2026-12-01' }) to!: string;
  @ApiProperty({ example: '2026-12-01', description: "The server's day in Cairo" }) today!: string;
  @ApiProperty({ type: StatsTotalsDto }) totals!: StatsTotalsDto;
  @ApiProperty({ type: StatsWindowsDto, description: 'Profiles that marked their notebook' })
  active_profiles!: StatsWindowsDto;
  @ApiProperty({
    type: StatsWindowsDto,
    description: 'Accounts that signed in or renewed a session',
  })
  active_accounts!: StatsWindowsDto;
  @ApiProperty({ type: [StageCountDto] }) profiles_per_stage!: StageCountDto[];
  @ApiProperty({ type: [StatsDayDto], description: 'Every day of the range, oldest first' })
  days!: StatsDayDto[];
}

/** The dashboard (core-admin): its numbers. Counts only; scope admin, the admin's church. */
@ApiTags('admin')
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin/stats')
export class AdminStatsController {
  constructor(private readonly insights: InsightsService) {}

  /**
   * Active profiles and accounts, new accounts and profiles, profiles per stage, marks,
   * complete days, joins, link requests and medals, per Cairo day. Default: the last 30
   * days; at most 366.
   */
  @Get()
  @ApiOkResponse({ type: StatsDto })
  stats(@Req() req: AuthRequest, @Query() query: StatsQueryDto): Promise<StatsDto> {
    return this.insights.stats(req.auth!.accountId, query);
  }
}
