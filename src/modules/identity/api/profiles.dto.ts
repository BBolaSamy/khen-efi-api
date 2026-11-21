import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { STAGES } from '../domain/profile';
import type { ProfileSummary } from '../application/profiles.service';

export class ProfileDto {
  @ApiProperty({ example: '0193a7c2-5b1e-7c3a-9f00-1b2c3d4e5f60' })
  id!: string;

  @ApiProperty({ example: 'مينا عادل' })
  display_name!: string;

  @ApiProperty({ enum: STAGES, nullable: true, example: 'primary' })
  stage!: string | null;

  @ApiProperty({ enum: ['self', 'guardian'], example: 'guardian' })
  role!: 'self' | 'guardian';

  @ApiProperty({ nullable: true, example: '0193a7c2-0000-7000-8000-000000000101' })
  program_id!: string | null;

  @ApiProperty({
    type: [String],
    example: ['notebook'],
    description: 'Features on for this profile',
  })
  features!: string[];
}

export class ProfileListDto {
  @ApiProperty({ type: [ProfileDto] })
  items!: ProfileDto[];

  @ApiProperty({ nullable: true, example: null, type: String })
  next_cursor!: string | null;
}

export class CreateDevProfileDto {
  @ApiProperty({ description: 'Client-made UUID; repeating it returns the same profile' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'مريم عادل' })
  @IsString()
  @Length(2, 80)
  display_name!: string;

  @ApiProperty({ enum: STAGES, example: 'prep' })
  @IsIn(STAGES)
  stage!: (typeof STAGES)[number];

  @ApiProperty({ enum: ['self', 'guardian'], example: 'guardian' })
  @IsIn(['self', 'guardian'])
  role!: 'self' | 'guardian';

  @ApiPropertyOptional({ example: '2013-05-20', description: 'YYYY-MM-DD' })
  @IsOptional()
  @IsDateString({ strict: true })
  birth_date?: string;

  @ApiPropertyOptional({ enum: ['male', 'female'] })
  @IsOptional()
  @IsIn(['male', 'female'])
  gender?: 'male' | 'female';
}

export function toProfileDto(p: ProfileSummary): ProfileDto {
  return {
    id: p.id,
    display_name: p.displayName,
    stage: p.stage,
    role: p.role,
    program_id: p.programId,
    features: p.features,
  };
}
