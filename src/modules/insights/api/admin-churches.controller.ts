import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { InsightsService } from '../application/insights.service';

export class ChurchDto {
  @ApiProperty({ example: '01937000-0000-7000-8000-00000000c4a1' }) id!: string;
  @ApiProperty({ example: 'الكنيسة' }) name!: string;
}

export class ChurchesDto {
  @ApiProperty({ type: [ChurchDto] }) items!: ChurchDto[];
}

/** The dashboard (core-admin): every church on the server, for a system admin (S-106). */
@ApiTags('admin')
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin/churches')
export class AdminChurchesController {
  constructor(private readonly insights: InsightsService) {}

  /** By name. Pass one as `?church=` to the routes about a church; with one, it is the default. */
  @Get()
  @ApiOkResponse({ type: ChurchesDto })
  async list(@Req() req: AuthRequest): Promise<ChurchesDto> {
    return { items: await this.insights.churches(req.auth!.accountId) };
  }
}
