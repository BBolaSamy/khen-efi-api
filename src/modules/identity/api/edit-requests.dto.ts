import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type { EditRequestView } from '../application/edit-requests.service';

/** The fields of the join form. Absent: no change. */
export class EditChangesDto {
  @ApiPropertyOptional({
    example: 'مينا عادل فهيم',
    description: 'Two to six words, Arabic letters',
  })
  @IsOptional()
  @IsString()
  @Length(3, 120)
  name?: string;

  @ApiPropertyOptional({ example: '2015-03-14' })
  @IsOptional()
  @IsString()
  @Length(10, 10)
  birth_date?: string;

  @ApiPropertyOptional({ enum: ['male', 'female'] })
  @IsOptional()
  @IsIn(['male', 'female'])
  gender?: 'male' | 'female';

  @ApiPropertyOptional({
    example: 9,
    description: '1-6 primary, 7-9 prep, 10-12 secondary, 13-18 university',
  })
  @IsOptional()
  @IsInt()
  study_year?: number;

  @ApiPropertyOptional({ example: '01012345678', description: "The person's own mobile" })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '01112345678',
    description: 'null clears it',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  father_phone?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: null,
    description: 'null clears it',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  mother_phone?: string | null;
}

export class AskEditDto {
  @ApiProperty({ description: 'Client-made UUID; repeating it returns the first request' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ type: EditChangesDto })
  @ValidateNested()
  @Type(() => EditChangesDto)
  changes!: EditChangesDto;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'اتنقلت سنة تالتة',
    maxLength: 300,
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

export class WithdrawEditDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;
}

export class EditValuesDto {
  @ApiPropertyOptional({ example: 'مينا عادل فهيم' }) name?: string;
  @ApiPropertyOptional({ example: '2015-03-14' }) birth_date?: string;
  @ApiPropertyOptional({ enum: ['male', 'female'] }) gender?: string;
  @ApiPropertyOptional({ example: 8 }) study_year?: number;
  @ApiPropertyOptional({ example: '+201012345678' }) phone?: string;
  @ApiPropertyOptional({ type: String, nullable: true }) father_phone?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) mother_phone?: string | null;
}

export class EditRequestDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['pending', 'approved', 'rejected', 'withdrawn'], example: 'pending' })
  state!: string;
  @ApiProperty({ type: EditValuesDto, description: 'Only the fields asked for' })
  changes!: EditValuesDto;
  @ApiProperty({
    type: EditValuesDto,
    description: 'The values when asked. A Church Admin person has no phone here (kept as HMAC)',
  })
  current!: EditValuesDto;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['core', 'church_admin'],
    description:
      'Approved: core is changed now; church_admin is changed by Church Admin, then the sync ' +
      'brings it back (shown after the next sync)',
  })
  applied_in!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The servant’s reason, on a rejection',
  })
  reason!: string | null;
  @ApiProperty({ example: '2026-11-27T10:00:00.000Z' }) created_at!: string;
  @ApiProperty({ type: String, nullable: true }) decided_at!: string | null;
}

export class EditRequestListDto {
  @ApiProperty({ type: [EditRequestDto], description: 'Newest first, at most 20' })
  items!: EditRequestDto[];
}

export function toEditRequestDto(
  r: Omit<EditRequestView, 'displayName' | 'personRef'>,
): EditRequestDto {
  return {
    id: r.id,
    state: r.state,
    changes: r.changes,
    current: r.current,
    note: r.note,
    applied_in: r.appliedIn,
    reason: r.reason,
    created_at: r.createdAt.toISOString(),
    decided_at: r.decidedAt?.toISOString() ?? null,
  };
}
