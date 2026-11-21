import { ApiProperty } from '@nestjs/swagger';
import type { MemberSummary } from '../application/follow-up.service';
import type { CohortRow } from '../domain/cohort';

export class CohortDto {
  @ApiProperty({ description: "The Core's id of the cohort, for the other cohort routes" })
  id!: string;
  @ApiProperty({ example: 'class-4a', description: "Church Admin's own id" }) ref!: string;
  @ApiProperty({ example: 'فصل رابعة ابتدائي' }) name!: string;
  @ApiProperty({ enum: ['service', 'class', 'group'], example: 'class' }) kind!: string;
  @ApiProperty({ nullable: true, example: 'svc-primary' }) parent_ref!: string | null;
  @ApiProperty({ nullable: true, example: 4 }) study_year!: number | null;
}

export class CohortListDto {
  @ApiProperty({ type: [CohortDto] }) items!: CohortDto[];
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
}

export class CohortSummaryDto {
  @ApiProperty() cohort_id!: string;
  @ApiProperty({ example: '2026-11-21', description: 'Today, in Cairo' }) day!: string;
  @ApiProperty({ type: [MemberSummaryDto] }) items!: MemberSummaryDto[];
}

export function toCohortDto(c: CohortRow): CohortDto {
  return {
    id: c.id,
    ref: c.ref,
    name: c.name,
    kind: c.kind,
    parent_ref: c.parentRef,
    study_year: c.studyYear,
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
  };
}
