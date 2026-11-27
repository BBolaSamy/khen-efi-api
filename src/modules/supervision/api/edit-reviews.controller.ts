import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import type { EditRequestView } from '../../identity';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { ReadsOthersData, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { EditReviewsService } from '../application/edit-reviews.service';

export class EditDecisionDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;
}

export class EditRejectDto extends EditDecisionDto {
  @ApiPropertyOptional({ type: String, nullable: true, example: 'كلمني الأول', maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string | null;
}

export class EditFieldsDto {
  @ApiPropertyOptional({ example: 'مينا عادل فهيم' }) name?: string;
  @ApiPropertyOptional({ example: '2015-03-14' }) birth_date?: string;
  @ApiPropertyOptional({ enum: ['male', 'female'] }) gender?: string;
  @ApiPropertyOptional({ example: 9 }) study_year?: number;
  @ApiPropertyOptional({ example: '+201012345678' }) phone?: string;
  @ApiPropertyOptional({ type: String, nullable: true }) father_phone?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) mother_phone?: string | null;
}

export class EditReviewDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '5512',
    description: "Church Admin's person id, or core:<uuid> for a profile written in the app",
  })
  person_ref!: string | null;
  @ApiProperty({ example: 'مينا عادل فهيم' }) display_name!: string;
  @ApiProperty({ enum: ['pending', 'approved', 'rejected', 'withdrawn'] }) state!: string;
  @ApiProperty({ type: EditFieldsDto, description: 'What the person asked for' })
  changes!: EditFieldsDto;
  @ApiProperty({ type: EditFieldsDto, description: 'What the Core held when asked' })
  current!: EditFieldsDto;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['core', 'church_admin'],
    description: 'Approved: changed in the Core now, or sent to Church Admin to change its record',
  })
  applied_in!: string | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty() created_at!: string;
}

export class EditReviewListDto {
  @ApiProperty({ type: [EditReviewDto], description: 'Waiting requests, oldest first' })
  items!: EditReviewDto[];
}

function toDto(v: EditRequestView): EditReviewDto {
  return {
    id: v.id,
    person_ref: v.personRef,
    display_name: v.displayName,
    state: v.state,
    changes: v.changes,
    current: v.current,
    note: v.note,
    applied_in: v.appliedIn,
    reason: v.reason,
    created_at: v.createdAt.toISOString(),
  };
}

/** Church Admin's «تعديل بيانات»: the class servant decides what a person asked to change. */
@ApiTags('supervision')
@ApiBearerAuth()
@RequireScopes('supervision')
@NoTransaction()
@Controller('v1')
export class EditReviewsController {
  constructor(private readonly reviews: EditReviewsService) {}

  /** The waiting requests of the cohort: asked next to held. Logged in access_log. */
  @Get('cohorts/:cohortId/edit-requests')
  @ApiOkResponse({ type: EditReviewListDto })
  @ReadsOthersData()
  async list(
    @Req() req: AuthRequest,
    @Param('cohortId') cohortId: string,
  ): Promise<EditReviewListDto> {
    return { items: (await this.reviews.list(req.auth!.accountId, cohortId)).map(toDto) };
  }

  /** Approves: a profile written in the app changes now; a Church Admin person's goes to Church Admin. */
  @Post('edit-requests/:id/approve')
  @HttpCode(200)
  @ApiOkResponse({ type: EditReviewDto })
  async approve(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() _body: EditDecisionDto,
  ): Promise<EditReviewDto> {
    return toDto(await this.reviews.decide(req.auth!.accountId, id, 'approved'));
  }

  /** Rejects, with an optional reason the person sees. */
  @Post('edit-requests/:id/reject')
  @HttpCode(200)
  @ApiOkResponse({ type: EditReviewDto })
  async reject(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: EditRejectDto,
  ): Promise<EditReviewDto> {
    return toDto(
      await this.reviews.decide(req.auth!.accountId, id, 'rejected', body.reason ?? null),
    );
  }
}
