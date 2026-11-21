import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';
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

  @ApiProperty({ example: false, description: 'Has a PIN: unlock it before opening the profile' })
  pin_protected!: boolean;
}

export class SetPinDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2468',
    description: '4 to 6 digits; null removes the PIN',
  })
  @ValidateIf((o: SetPinDto) => o.pin !== null)
  @Matches(/^\d{4,6}$/, { message: 'pin must be 4 to 6 digits' })
  pin!: string | null;
}

export class PinStateDto {
  @ApiProperty({ example: true }) pin_protected!: boolean;
}

export class UnlockDto {
  @ApiProperty({ example: '2468' })
  @IsString()
  @Length(4, 6)
  pin!: string;
}

export class UnlockedDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-11-21T10:30:00.000Z',
    description: 'Until when this session may open the profile; null when it has no PIN',
  })
  unlocked_until!: string | null;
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
    pin_protected: p.pinProtected,
  };
}
