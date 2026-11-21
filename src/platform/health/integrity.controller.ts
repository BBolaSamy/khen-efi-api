import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/auth-request';
import { RequireScopes } from '../auth/decorators';
import { NoTransaction } from '../database/transaction.interceptor';
import { IntegrityService } from './integrity.service';

export class TableCountDto {
  @ApiProperty({ example: 'day_log' }) table!: string;
  @ApiProperty({ example: 3650000 }) rows!: number;
}

export class IntegrityDto {
  @ApiProperty({ example: '2026-11-21T09:00:00.000Z' }) checked_at!: string;
  @ApiProperty({ nullable: true, example: '20261121340000_enrollment_ended_at' })
  migration!: string | null;
  @ApiProperty({ nullable: true, example: '2026-11-20', description: 'The latest marked day' })
  latest_day!: string | null;
  @ApiProperty({ type: [TableCountDto] }) tables!: TableCountDto[];
}

/** The restore drill (docs/restore.md): the dashboard's admin, scope admin. */
@ApiTags('admin')
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin/integrity')
export class IntegrityController {
  constructor(private readonly integrity: IntegrityService) {}

  /** Row counts per table for the admin's church and the latest marked day. */
  @Get()
  @ApiOkResponse({ type: IntegrityDto })
  async report(@Req() req: AuthRequest): Promise<IntegrityDto> {
    const r = await this.integrity.report(req.auth!.accountId);
    return {
      checked_at: r.checkedAt.toISOString(),
      migration: r.migration,
      latest_day: r.latestDay,
      tables: r.tables,
    };
  }
}
