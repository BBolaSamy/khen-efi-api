import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import type { MemberSummary } from '../application/follow-up.service';
import type { CohortRow } from '../domain/cohort';

/** One cohort in the list. Its own name: the integration body is `CohortDto` (S-093). */
export class CohortItemDto {
  @ApiProperty({ description: "The Core's id of the cohort, for the other cohort routes" })
  id!: string;
  @ApiProperty({ example: 'class-4a', description: "Church Admin's own id" }) ref!: string;
  @ApiProperty({ example: 'فصل رابعة ابتدائي' }) name!: string;
  @ApiProperty({
    enum: ['service', 'class', 'group', 'servants'],
    example: 'class',
    description: 'servants: the servants of a service, for its leader and the priest',
  })
  kind!: string;
  @ApiProperty({ nullable: true, example: 'svc-primary' }) parent_ref!: string | null;
  @ApiProperty({ nullable: true, example: 4 }) study_year!: number | null;
  @ApiProperty({
    example: false,
    description: 'Always false here: archived cohorts are not listed',
  })
  deleted!: boolean;
  @ApiProperty({
    example: '2026-11-21T09:30:00.000Z',
    description: 'When the Core last stored a change to this cohort',
  })
  updated_at!: string;
}

export class CohortListDto {
  @ApiProperty({ type: [CohortItemDto] }) items!: CohortItemDto[];
  @ApiProperty({ nullable: true, example: null }) next_cursor!: string | null;
}

export class MemberSummaryDto {
  @ApiProperty({ example: '5512' }) person_ref!: string;
  @ApiProperty({ example: true, description: 'false: has not activated the app yet' })
  linked!: boolean;
  @ApiProperty({ example: true }) marked_today!: boolean;
  @ApiProperty({ example: 5, description: 'Complete days among the last 7' })
  complete_days_7d!: number;
  @ApiProperty({ example: 9 }) streak!: number;
  @ApiProperty({ nullable: true, example: 1 }) level!: number | null;
  @ApiProperty({ nullable: true, example: 2 }) part!: number | null;
  @ApiProperty({ example: false }) needs_encouragement!: boolean;
  @ApiProperty({
    enum: ['none', 'watered', 'thirsty', 'wilting', 'last_day', 'dead'],
    example: 'thirsty',
    description: 'The tree now: last_day is «النهارده آخر يوم لشجرته»',
  })
  tree_thirst_state!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-11-15' })
  last_communion!: string | null;
}

export class CohortSummaryDto {
  @ApiProperty() cohort_id!: string;
  @ApiProperty({ example: '2026-11-21', description: 'Today, in Cairo' }) day!: string;
  @ApiProperty({ type: [MemberSummaryDto] }) items!: MemberSummaryDto[];
}

export function toCohortItemDto(c: CohortRow): CohortItemDto {
  return {
    id: c.id,
    ref: c.ref,
    name: c.name,
    kind: c.kind,
    parent_ref: c.parentRef,
    study_year: c.studyYear,
    deleted: false,
    updated_at: c.updatedAt.toISOString(),
  };
}

export function toMemberSummaryDto(m: MemberSummary): MemberSummaryDto {
  return {
    person_ref: m.personRef,
    linked: m.linked,
    marked_today: m.markedToday,
    complete_days_7d: m.completeDays7d,
    streak: m.streak,
    level: m.level,
    part: m.part,
    needs_encouragement: m.needsEncouragement,
    tree_thirst_state: m.treeThirstState,
    last_communion: m.lastCommunion,
  };
}

/** Encouragement: to named members, or to all who need it; the servant's words or a template. */
export class EncourageDto {
  @ApiProperty({ description: 'Client-made UUID; the same op_id sends each person one message' })
  @IsUUID()
  op_id!: string;

  @ApiPropertyOptional({ type: [String], example: ['5512'], description: 'Or all_needing: true' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @Matches(/^[A-Za-z0-9_.:-]{1,128}$/, { each: true })
  person_refs?: string[];

  @ApiPropertyOptional({
    example: false,
    description: 'Everyone in the cohort who needs encouragement',
  })
  @IsOptional()
  @IsBoolean()
  all_needing?: boolean;

  @ApiPropertyOptional({ example: 'وحشتنا يا بطل، مستنيينك', description: 'Up to 200 characters' })
  @IsOptional()
  @IsString()
  @Length(1, 200)
  text?: string;

  @ApiPropertyOptional({
    enum: ['encouragement'],
    description: "Without text: the stage's template",
  })
  @IsOptional()
  @IsIn(['encouragement'])
  template?: 'encouragement';
}

export class SkippedDto {
  @ApiProperty({ example: '5513' }) person_ref!: string;
  @ApiProperty({ enum: ['not_linked', 'outside_assignment'], example: 'not_linked' })
  reason!: string;
}

export class EncourageResultDto {
  @ApiProperty({ type: [String], example: ['5512'] }) sent!: string[];
  @ApiProperty({ type: [SkippedDto] }) skipped!: SkippedDto[];
}
