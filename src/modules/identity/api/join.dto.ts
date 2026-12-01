import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { IsArabicName } from './arabic-name.validator';

export class JoinDto {
  @ApiProperty({ description: 'Client-made UUID; the same op_id returns the first answer' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({
    example: 'مينا عادل فهيم',
    description:
      "The child's three or four names. A written profile (gender and study_year) needs two to " +
      'six words in Arabic letters, or 422 with field name',
  })
  @IsString()
  @Length(3, 120)
  @IsArabicName()
  name!: string;

  @ApiProperty({
    example: '2015-03-14',
    description:
      'A day that has passed (Cairo), from 1900-01-01; otherwise 422 with field birth_date',
  })
  @IsDateString({ strict: true })
  @Length(10, 10)
  birth_date!: string;

  @ApiProperty({ example: '01012345678', description: "The child's, the father's or the mother's" })
  @IsString()
  @Length(8, 20)
  phone!: string;

  @ApiPropertyOptional({
    example: 'مارك',
    description: 'The answer to "which one do you mean?": one of the offered first names',
  })
  @IsOptional()
  @IsString()
  @Length(2, 40)
  @IsArabicName()
  choice?: string;

  @ApiPropertyOptional({ description: 'The token of a class invite link or QR code' })
  @IsOptional()
  @IsString()
  @Length(10, 2000)
  invite?: string;

  @ApiPropertyOptional({
    enum: ['guardian', 'self'],
    example: 'guardian',
    description:
      "self: the child's own account (his own phone). Only from the church's minimum study " +
      'year (min_independent_study_year); below it, 422 and a guardian links him.',
  })
  @IsOptional()
  @IsIn(['guardian', 'self'])
  role?: 'guardian' | 'self';

  @ApiPropertyOptional({
    enum: ['male', 'female'],
    description:
      'A profile written from a class link (with invite and study_year): it opens at once ' +
      '(outcome linked; the class link is the servant approval). It continues the person ' +
      'Church Admin holds when that is safe, or is a new profile in the class. Default role: self',
  })
  @IsOptional()
  @IsIn(['male', 'female'])
  gender?: 'male' | 'female';

  @ApiPropertyOptional({
    example: 8,
    description: 'School year 1-18: 1-6 primary, 7-9 prep, 10-12 secondary, 13-18 university',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(18)
  study_year?: number;

  @ApiPropertyOptional({
    example: '01112223344',
    description: "Written profile: the father's mobile",
  })
  @IsOptional()
  @IsString()
  @Length(0, 20)
  father_phone?: string;

  @ApiPropertyOptional({
    example: '01001234567',
    description: "Written profile: the mother's mobile",
  })
  @IsOptional()
  @IsString()
  @Length(0, 20)
  mother_phone?: string;
}

/** One of the account's own join requests: where it stands. */
export class JoinRequestDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    enum: ['pending', 'provisional', 'approved', 'rejected'],
    example: 'pending',
    description:
      'pending: waits for the servant. provisional: linked at once, open profile_id; the ' +
      'servant has not confirmed yet. approved: open profile_id. rejected: ask your servant',
  })
  state!: string;
  @ApiProperty({ enum: ['join', 'sibling', 'written'], example: 'written' }) source!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The profile, once provisional or approved',
  })
  profile_id!: string | null;
  @ApiProperty({ example: 'كاترين فادي لطيف' }) name!: string;
  @ApiProperty() created_at!: string;
  @ApiProperty({ type: String, nullable: true }) decided_at!: string | null;
}

export class JoinRequestListDto {
  @ApiProperty({ type: [JoinRequestDto] }) items!: JoinRequestDto[];
  @ApiProperty({ nullable: true, example: null }) next_cursor!: string | null;
}

export class JoinResultDto {
  @ApiProperty({
    enum: ['linked', 'pending', 'not_found', 'which_one'],
    example: 'linked',
    description:
      'linked: start now (provisional until the servant reviews). pending: waiting for your ' +
      'servant. not_found: talk to your servant. which_one: twins; send again with `choice` ' +
      'and a new op_id.',
  })
  outcome!: 'linked' | 'pending' | 'not_found' | 'which_one';

  @ApiProperty({ nullable: true, description: 'Open it with GET /v1/profiles when linked' })
  profile_id!: string | null;

  @ApiProperty({ nullable: true, description: 'The link request, when one was made' })
  request_id!: string | null;

  @ApiProperty({
    type: [String],
    nullable: true,
    example: null,
    description: "which_one only: the twins' first names to choose from",
  })
  choices!: string[] | null;
}

export class AcceptSuggestionDto {
  @ApiProperty({ description: 'Client-made UUID; the same op_id returns the first answer' })
  @IsUUID()
  op_id!: string;
}

/** "Is this also your child?" */
export class SuggestionDto {
  @ApiProperty({ description: 'Accept it with POST /v1/profiles/suggestions/{id}/accept' })
  id!: string;
  @ApiProperty({ example: 'مريم', description: 'The first name only' }) first_name!: string;
  @ApiProperty({ description: "The account's profile he is a sibling of" }) sibling_of!: string;
}

export class SuggestionListDto {
  @ApiProperty({ type: [SuggestionDto] }) items!: SuggestionDto[];
  @ApiProperty({ nullable: true, example: null }) next_cursor!: string | null;
}
