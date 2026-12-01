import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { ReadsOthersData, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { InsightsService, PeoplePage } from '../application/insights.service';

export class PeopleQueryDto {
  @ApiPropertyOptional({ example: 'مينا', description: 'Part of the name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ example: 'primary', description: 'The stage of the current enrollment' })
  @IsOptional()
  @IsIn(['primary', 'prep', 'secondary', 'university', 'servant'])
  stage?: string;

  @ApiPropertyOptional({ enum: ['yes', 'no'], description: 'Opened by an account or not' })
  @IsOptional()
  @IsIn(['yes', 'no'])
  linked?: 'yes' | 'no';

  @ApiPropertyOptional({ description: 'next_cursor of the page before' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cursor?: string;

  @ApiPropertyOptional({ description: 'The church (GET /v1/admin/churches); optional with one' })
  @IsOptional()
  @IsString()
  church?: string;

  @ApiPropertyOptional({ example: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AdminPersonDto {
  @ApiProperty({ example: '0193b1c2-…' }) profile_id!: string;
  @ApiProperty({
    nullable: true,
    type: String,
    example: '5512',
    description: "Church Admin's id, or core:… for a profile written in the app",
  })
  person_ref!: string | null;
  @ApiProperty({ example: 'مينا عادل فهيم', description: 'As Church Admin holds it' })
  name!: string;
  @ApiProperty({ nullable: true, type: String, example: 'primary' }) stage!: string | null;
  @ApiProperty({ type: [String], example: ['رابعة ابتدائي'], description: 'Active cohorts' })
  cohorts!: string[];
  @ApiProperty({ example: true, description: 'At least one account opens the profile' })
  linked!: boolean;
  @ApiProperty({ example: 1 }) accounts!: number;
  @ApiProperty({ example: '2026-11-21T09:00:00.000Z', description: 'In the Core since' })
  created_at!: string;
  @ApiProperty({
    nullable: true,
    type: String,
    example: '2026-11-22T18:30:00.000Z',
    description: 'When the first account that opens it now opened it',
  })
  linked_at!: string | null;
  @ApiProperty({
    nullable: true,
    type: String,
    example: '2026-12-01',
    description: 'The Cairo day of the latest mark; null: never marked',
  })
  last_active_day!: string | null;
}

export class AdminPeopleDto {
  @ApiProperty({ type: [AdminPersonDto] }) items!: AdminPersonDto[];
  @ApiProperty({ example: 300, description: 'All the people that match, on every page' })
  total!: number;
  @ApiProperty({ nullable: true, type: String, description: 'null: the last page' })
  next_cursor!: string | null;
}

/** The dashboard (core-admin): the church's people. Scope admin; each read is logged. */
@ApiTags('admin')
@ApiBearerAuth()
@RequireScopes('admin')
@NoTransaction()
@Controller('v1/admin/people')
export class AdminPeopleController {
  constructor(private readonly insights: InsightsService) {}

  /**
   * By name, 50 a page: the name Church Admin holds, the stage, the classes, linked or not,
   * and the last day the person marked. Never a birth date, a number or the notebook. Every
   * person shown is written to access_log as read by the admin.
   */
  @Get()
  @ReadsOthersData()
  @ApiOkResponse({ type: AdminPeopleDto })
  people(@Req() req: AuthRequest, @Query() query: PeopleQueryDto): Promise<PeoplePage> {
    return this.insights.people(req.auth!.accountId, query);
  }
}
