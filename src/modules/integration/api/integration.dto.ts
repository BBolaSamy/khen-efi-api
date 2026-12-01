import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Allow,
  ArrayMaxSize,
  ArrayUnique,
  IsUUID,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class PhonesDto {
  @ApiPropertyOptional({ type: [String], example: ['01012345678'] })
  @IsOptional()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  self?: string[];

  @ApiPropertyOptional({ type: [String], example: ['+201112345678'] })
  @IsOptional()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  father?: string[];

  @ApiPropertyOptional({ type: [String], example: [] })
  @IsOptional()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  mother?: string[];
}

/** The full person record, as Church Admin holds it. Sending it again is safe. */
export class PersonDto {
  @ApiProperty({ example: 'مينا عادل فهيم' })
  @IsString()
  @Length(1, 200)
  name!: string;

  @ApiPropertyOptional({ enum: ['male', 'female'], nullable: true, example: 'male' })
  @IsOptional()
  @IsIn(['male', 'female'])
  gender?: 'male' | 'female' | null;

  @ApiPropertyOptional({ nullable: true, example: '2015-03-14' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Length(10, 10)
  birth_date?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 4,
    description: '1-6 primary, 7-9 prep, 10-12 secondary, 13+ university',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  study_year?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 'fam-204' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  family_ref?: string | null;

  @ApiPropertyOptional({ type: PhonesDto, description: 'Stored as HMAC only' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PhonesDto)
  phones?: PhonesDto;

  @ApiPropertyOptional({ description: 'Accepted and dropped: addresses stay in Church Admin' })
  @Allow()
  address?: unknown;

  @ApiPropertyOptional({ example: false, description: 'True archives the profile; data is kept' })
  @IsOptional()
  @IsBoolean()
  deleted?: boolean;

  @ApiProperty({ example: '2026-11-21T09:30:00Z', description: 'Last change in Church Admin' })
  @IsISO8601({ strict: true })
  updated_at!: string;
}

export class PersonSyncDto {
  @ApiProperty({ example: '5512' }) person_ref!: string;
  @ApiProperty({ example: true, description: 'False when this record was not newer' })
  applied!: boolean;
  @ApiProperty({ enum: ['active', 'archived'], nullable: true, example: 'active' })
  state!: 'active' | 'archived' | null;
}

/** A Church Admin user: his Firebase uid is in the path. */
export class UserDto {
  @ApiProperty({ example: '5512', description: 'The person this user is linked to' })
  @IsString()
  @Matches(/^[A-Za-z0-9_.:-]{1,128}$/)
  person_ref!: string;

  @ApiPropertyOptional({ description: 'Accepted and dropped: the Core keeps no email' })
  @Allow()
  email?: unknown;

  @ApiProperty({
    enum: ['approved', 'pending', 'disabled'],
    example: 'approved',
    description: 'Only an approved user can sign in to the Core',
  })
  @IsIn(['approved', 'pending', 'disabled'])
  state!: 'approved' | 'pending' | 'disabled';

  @ApiPropertyOptional({
    example: false,
    description:
      "Holds Church Admin's admin permission. Accepted and kept; since 1 December 2026 it opens nothing in the Core (the dashboard has its own users, S-106)",
  })
  @IsOptional()
  @IsBoolean()
  admin?: boolean;

  @ApiProperty({ example: '2026-11-21T09:30:00Z', description: 'Last change in Church Admin' })
  @IsISO8601({ strict: true })
  updated_at!: string;
}

export class UserSyncDto {
  @ApiProperty({ example: 'k2Jd9sQx0aT1' }) uid!: string;
  @ApiProperty({ example: true, description: 'False when this record was not newer' })
  applied!: boolean;
  @ApiProperty({
    enum: ['provisioned', 'waiting_for_person', 'disabled'],
    nullable: true,
    example: 'provisioned',
    description: 'waiting_for_person comes with 202: it completes when the person arrives',
  })
  state!: 'provisioned' | 'waiting_for_person' | 'disabled' | null;
}

const REF_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

/** A service, class or group. The parent may arrive later. */
export class CohortDto {
  @ApiProperty({ example: 'فصل رابعة ابتدائي' })
  @IsString()
  @Length(1, 200)
  name!: string;

  @ApiProperty({ enum: ['service', 'class', 'group'], example: 'class' })
  @IsIn(['service', 'class', 'group'])
  kind!: 'service' | 'class' | 'group';

  @ApiPropertyOptional({
    nullable: true,
    example: 'svc-primary',
    description: 'The parent service',
  })
  @IsOptional()
  @IsString()
  @Matches(REF_PATTERN)
  parent_ref?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 4, description: 'Sets the stage of members' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  study_year?: number | null;

  @ApiPropertyOptional({ example: false, description: 'True archives the cohort' })
  @IsOptional()
  @IsBoolean()
  deleted?: boolean;

  @ApiProperty({ example: '2026-11-21T09:30:00Z' })
  @IsISO8601({ strict: true })
  updated_at!: string;
}

export class CohortSyncDto {
  @ApiProperty({ example: 'class-4a' }) ref!: string;
  @ApiProperty({ example: true }) applied!: boolean;
  @ApiProperty({ enum: ['active', 'archived'], nullable: true, example: 'active' })
  state!: 'active' | 'archived' | null;
}

export class AssignmentScopeDto {
  @ApiPropertyOptional({ enum: ['male', 'female'], nullable: true, example: 'male' })
  @IsOptional()
  @IsIn(['male', 'female'])
  gender?: 'male' | 'female' | null;

  @ApiPropertyOptional({ nullable: true, example: 4 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  study_year?: number | null;
}

/**
 * Who, on what, with which permissions: a makhdoum's membership, a servant's assignment on a
 * cohort, or the priest's role (every servant and makhdoum of the church).
 */
export class AssignmentDto {
  @ApiProperty({ enum: ['membership', 'servant', 'priest'], example: 'servant' })
  @IsIn(['membership', 'servant', 'priest'])
  kind!: 'membership' | 'servant' | 'priest';

  @ApiProperty({ example: '900', description: 'The member, the servant or the priest' })
  @IsString()
  @Matches(REF_PATTERN)
  person_ref!: string;

  @ApiPropertyOptional({ nullable: true, example: 'class-4a', description: 'Not for the priest' })
  @IsOptional()
  @IsString()
  @Matches(REF_PATTERN)
  cohort_ref?: string | null;

  @ApiPropertyOptional({ type: AssignmentScopeDto, description: "A servant's scope" })
  @IsOptional()
  @ValidateNested()
  @Type(() => AssignmentScopeDto)
  scope?: AssignmentScopeDto;

  @ApiPropertyOptional({
    enum: ['view', 'set_rule', 'follow_servants'],
    isArray: true,
    example: ['view', 'set_rule'],
    description: "A servant's permissions; the priest always has view and set_rule",
  })
  @IsOptional()
  @IsIn(['view', 'set_rule', 'follow_servants'], { each: true })
  @ArrayUnique()
  permissions?: ('view' | 'set_rule' | 'follow_servants')[];

  @ApiPropertyOptional({ example: false, description: 'True removes the permission at once' })
  @IsOptional()
  @IsBoolean()
  deleted?: boolean;

  @ApiProperty({ example: '2026-11-21T09:30:00Z' })
  @IsISO8601({ strict: true })
  updated_at!: string;
}

export class AssignmentSyncDto {
  @ApiProperty({ example: 'asg-77' }) ref!: string;
  @ApiProperty({ example: true }) applied!: boolean;
  @ApiProperty({
    enum: ['active', 'removed', 'waiting_for_person', 'waiting_for_cohort'],
    nullable: true,
    example: 'active',
    description: 'waiting_* comes with 202: it applies when the record it points to arrives',
  })
  state!: 'active' | 'removed' | 'waiting_for_person' | 'waiting_for_cohort' | null;
}

export class HeldRefDto {
  @ApiProperty({ example: '5512' })
  @IsString()
  @Matches(REF_PATTERN)
  ref!: string;

  @ApiProperty({ example: '2026-11-21T09:30:00Z' })
  @IsISO8601({ strict: true })
  updated_at!: string;
}

/** One page of the nightly reconciliation of one record kind. */
export class ReconcileDto {
  @ApiProperty({ description: 'Client-made UUID, the same for every page of one run' })
  @IsUUID()
  run_id!: string;

  @ApiProperty({ enum: ['person', 'user', 'cohort', 'assignment'], example: 'person' })
  @IsIn(['person', 'user', 'cohort', 'assignment'])
  kind!: 'person' | 'user' | 'cohort' | 'assignment';

  @ApiProperty({ type: [HeldRefDto], description: 'Up to 1000 refs per page' })
  @ValidateNested({ each: true })
  @Type(() => HeldRefDto)
  @ArrayMaxSize(1000)
  items!: HeldRefDto[];

  @ApiProperty({ example: true, description: 'True on the last page: the Core then lists extra' })
  @IsBoolean()
  last_page!: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'True for the check after resending: a difference left raises an alert',
  })
  @IsOptional()
  @IsBoolean()
  after_resend?: boolean;
}

export class ReconcileResultDto {
  @ApiProperty({ type: [String], example: ['5530'], description: 'Never arrived: send them' })
  missing!: string[];
  @ApiProperty({ type: [String], example: [], description: 'Older in the Core: send them again' })
  stale!: string[];
  @ApiProperty({
    type: [String],
    nullable: true,
    example: [],
    description:
      'Last page only: refs the Core holds that were not sent (deleted in Church Admin?)',
  })
  extra!: string[] | null;
  @ApiProperty({ example: true }) done!: boolean;
}

export class CountsDto {
  @ApiProperty({ example: 120 }) people!: number;
  @ApiProperty({ example: 14 }) users!: number;
  @ApiProperty({ example: 9 }) cohorts!: number;
  @ApiProperty({ example: 140 }) assignments!: number;
}

export class SacramentDateDto {
  @ApiProperty({ enum: ['confession', 'communion'], example: 'confession' })
  @IsIn(['confession', 'communion'])
  kind!: 'confession' | 'communion';

  @ApiProperty({ example: '2026-11-20' })
  @IsDateString({ strict: true })
  @Length(10, 10)
  date!: string;
}

/** Confession and communion dates recorded in Church Admin. */
export class SacramentsDto {
  @ApiProperty({ type: [SacramentDateDto], description: 'Dates already held are ignored' })
  @ValidateNested({ each: true })
  @Type(() => SacramentDateDto)
  @ArrayMaxSize(500)
  sacraments!: SacramentDateDto[];
}

export class SacramentsResultDto {
  @ApiProperty({ example: '5512' }) person_ref!: string;
  @ApiProperty({ example: 1, description: 'How many dates were new' }) added!: number;
  @ApiProperty({
    example: false,
    description:
      'true (with 202): the person is not in the Core yet; the dates are kept and recorded when he arrives',
  })
  waiting!: boolean;
}
