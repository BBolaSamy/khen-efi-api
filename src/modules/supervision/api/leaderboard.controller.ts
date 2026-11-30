import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { FeatureKey, ReadsOthersData, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { CoreError } from '../../../platform/errors/core-error';
import { Board, BoardRow, LeaderboardService } from '../application/leaderboard.service';
import type { BoardPeriod } from '../domain/leaderboard';

export class BoardRulesDto {
  @ApiProperty({ example: 1, description: 'Each item of a day that reached its target' })
  mark!: number;
  @ApiProperty({ example: 2, description: 'A complete day, on top of its marks' })
  complete_day!: number;
  @ApiProperty({ example: 10, description: 'A finished book of the library' })
  finished_book!: number;
}

/** «نقطك جاية منين»: where the points come from. Attendance is not counted yet. */
export class BoardPartsDto {
  @ApiProperty({ example: 40 }) items_done!: number;
  @ApiProperty({ example: 40 }) items_points!: number;
  @ApiProperty({ example: 12 }) complete_days!: number;
  @ApiProperty({ example: 24 }) complete_days_points!: number;
  @ApiProperty({ example: 1 }) books!: number;
  @ApiProperty({ example: 10 }) books_points!: number;
}

export class BoardRowDto {
  @ApiProperty({ example: 1, description: 'Equal points share a place (1, 2, 2, 4)' })
  rank!: number;
  @ApiProperty({ example: 'مينا عادل', description: 'The first two names' }) name!: string;
  @ApiProperty({ example: 74 }) points!: number;
  @ApiProperty({ example: false, description: "The asking profile's own row" }) me!: boolean;
  @ApiProperty({ type: BoardPartsDto }) parts!: BoardPartsDto;
}

export class BoardMeDto {
  @ApiProperty({ example: 4 }) rank!: number;
  @ApiProperty({ example: 61 }) points!: number;
  @ApiProperty({ example: 12, description: 'How many are on the board' }) of!: number;
}

export class LeaderboardDto {
  @ApiProperty({ type: Number, nullable: true, example: 11, description: '1-18; null: no board' })
  study_year!: number | null;
  @ApiProperty({ enum: ['year', 'month'], example: 'year' }) period!: string;
  @ApiProperty({ example: '2026-09-11', description: 'The last Nayrouz, or the 1st of the month' })
  from!: string;
  @ApiProperty({ example: '2026-11-30' }) to!: string;
  @ApiProperty({ type: BoardRulesDto }) rules!: BoardRulesDto;
  @ApiProperty({ type: [BoardRowDto], description: 'Highest first' }) items!: BoardRowDto[];
  @ApiProperty({ type: BoardMeDto, nullable: true }) me!: BoardMeDto | null;
}

export class ServantBoardRowDto extends BoardRowDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: '5512',
    description: 'For someone you follow: opens «صفحة المخدوم»; null for the others',
  })
  person_ref!: string | null;
}

export class ServantLeaderboardDto {
  @ApiProperty({ type: [Number], example: [10, 11, 12], description: 'The years you may open' })
  study_years!: number[];
  @ApiProperty({ type: Number, nullable: true, example: 11 }) study_year!: number | null;
  @ApiProperty({ enum: ['year', 'month'] }) period!: string;
  @ApiProperty({ example: '2026-09-11' }) from!: string;
  @ApiProperty({ example: '2026-11-30' }) to!: string;
  @ApiProperty({ type: BoardRulesDto, nullable: true }) rules!: BoardRulesDto | null;
  @ApiProperty({ type: [ServantBoardRowDto] }) items!: ServantBoardRowDto[];
}

function periodOf(raw: string | undefined): BoardPeriod {
  if (raw === undefined || raw === 'year') return 'year';
  if (raw === 'month') return 'month';
  throw new CoreError('validation_failed', 'Unknown period', {
    fields: [{ field: 'period', problems: ['period must be year or month'] }],
  });
}

function rowDto(r: BoardRow): BoardRowDto {
  const p = r.parts;
  return {
    rank: r.rank,
    name: r.name,
    points: r.points,
    me: r.me,
    parts: {
      items_done: p.itemsDone,
      items_points: p.itemsPoints,
      complete_days: p.completeDays,
      complete_days_points: p.completeDaysPoints,
      books: p.books,
      books_points: p.booksPoints,
    },
  };
}

function boardFields(b: Board) {
  return { study_year: b.studyYear, period: b.period, from: b.from, to: b.to };
}

/** «النقط والترتيب»: the board of the profile's school year (owner, 30 November 2026). */
@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@FeatureKey('leaderboard')
@NoTransaction()
@Controller('v1/profiles/:profileId/leaderboard')
export class ProfileLeaderboardController {
  constructor(private readonly boards: LeaderboardService) {}

  /** Everyone of the profile's school year who uses the app, with names and points. */
  @Get()
  @ApiQuery({ name: 'period', required: false, enum: ['year', 'month'] })
  @ApiOkResponse({ type: LeaderboardDto })
  async read(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Query('period') period?: string,
  ): Promise<LeaderboardDto> {
    const b = await this.boards.forProfile(req.coreScope!.tenantId!, profileId, periodOf(period));
    return {
      ...boardFields(b),
      rules: b.rules!,
      items: b.rows.map(rowDto),
      me: b.me ? { rank: b.me.rank, points: b.me.points, of: b.rows.length } : null,
    };
  }
}

/** «ترتيب الفصل» in Church Admin: the boards of the years of the people a servant follows. */
@ApiTags('supervision')
@ApiBearerAuth()
@RequireScopes('supervision')
@NoTransaction()
@Controller('v1/leaderboard')
export class ServantLeaderboardController {
  constructor(private readonly boards: LeaderboardService) {}

  /** One school year's board (the first you may open when none is given). Logged. */
  @Get()
  @ApiOperation({
    summary: "A school year's board, for a servant or the priest",
    description:
      "The years of the people he follows, within his assignment's scope; person_ref only on " +
      'their rows. Only people who have the leaderboard feature are on it; a year where none ' +
      'of the people he follows has it (the board switched off) is 403 feature_disabled.',
  })
  @ApiQuery({ name: 'study_year', required: false, example: 11 })
  @ApiQuery({ name: 'period', required: false, enum: ['year', 'month'] })
  @ApiOkResponse({ type: ServantLeaderboardDto })
  @ReadsOthersData()
  async read(
    @Req() req: AuthRequest,
    @Query('study_year') studyYear?: string,
    @Query('period') period?: string,
  ): Promise<ServantLeaderboardDto> {
    let year: number | null = null;
    if (studyYear !== undefined) {
      year = Number(studyYear);
      if (!Number.isInteger(year) || year < 1 || year > 18) {
        throw new CoreError('validation_failed', 'Unknown school year', {
          fields: [{ field: 'study_year', problems: ['study_year must be 1 to 18'] }],
        });
      }
    }
    const b = await this.boards.forServant(req.auth!.accountId, year, periodOf(period));
    return {
      ...boardFields(b),
      study_years: b.studyYears,
      rules: b.rules,
      items: b.rows.map((r) => ({ ...rowDto(r), person_ref: r.personRef })),
    };
  }
}
