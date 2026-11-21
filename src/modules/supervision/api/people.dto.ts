import { ApiProperty } from '@nestjs/swagger';
import type { FollowerDay } from '../../../platform/ports/notebook-reader';
import type { PersonSummary } from '../application/people-follow.service';

export class SummaryTreeDto {
  @ApiProperty({ example: 3 }) stage!: number;
  @ApiProperty({ example: false }) thirsty!: boolean;
}

/** Design section 11, "the makhdoum summary, as a follower sees it". Progress only. */
export class PersonSummaryDto {
  @ApiProperty({ example: '5512' }) person_ref!: string;
  @ApiProperty({ example: true, description: 'false: has not activated the app; the rest is null' })
  linked!: boolean;
  @ApiProperty({ nullable: true, example: 'primary' }) stage!: string | null;
  @ApiProperty({ nullable: true, example: 1 }) level!: number | null;
  @ApiProperty({ nullable: true, example: 2 }) part!: number | null;
  @ApiProperty({ nullable: true, example: 9 }) streak!: number | null;
  @ApiProperty({ nullable: true, example: 21 }) longest_streak!: number | null;
  @ApiProperty({ type: SummaryTreeDto, nullable: true }) tree!: SummaryTreeDto | null;
  @ApiProperty({ nullable: true, example: 5 }) complete_days_7d!: number | null;
  @ApiProperty({ nullable: true, example: 19 }) complete_days_30d!: number | null;
  @ApiProperty({ nullable: true, example: 7 }) medals!: number | null;
  @ApiProperty({ nullable: true, example: '2026-10-30' }) last_confession!: string | null;
  @ApiProperty({ nullable: true, example: '2026-11-15' }) last_communion!: string | null;
  @ApiProperty({ nullable: true, example: false }) needs_encouragement!: boolean | null;
}

export class FollowerItemDto {
  @ApiProperty({ example: 'bible' }) key!: string;
  @ApiProperty({ enum: ['check', 'count'], example: 'count' }) type!: string;
  @ApiProperty({ example: 2 }) target!: number;
  @ApiProperty({ example: 1 }) value!: number;
  @ApiProperty({ example: true }) core!: boolean;
}

export class FollowerTreeDto {
  @ApiProperty({ example: 3 }) stage!: number;
  @ApiProperty({ example: false }) thirsty!: boolean;
  @ApiProperty({ example: 2 }) fruits!: number;
  @ApiProperty({ example: 1 }) branches!: number;
  @ApiProperty({ example: false }) dead!: boolean;
  @ApiProperty({ nullable: true, example: '2026-10-01' }) planted_on!: string | null;
}

export class FollowerProgressDto {
  @ApiProperty({ example: 12 }) streak!: number;
  @ApiProperty({ example: 21 }) longest_streak!: number;
  @ApiProperty({ example: 2 }) level!: number;
  @ApiProperty({ example: 1 }) part!: number;
  @ApiProperty({ example: 47 }) complete_days!: number;
  @ApiProperty({ example: 120 }) days_needed!: number;
  @ApiProperty({ type: FollowerTreeDto }) tree!: FollowerTreeDto;
}

/** A day of someone else's notebook: the day shape, always read-only. */
export class FollowerDayDto {
  @ApiProperty({ example: '2026-11-21' }) day!: string;
  @ApiProperty({ example: false, description: 'Always false: a servant never marks for anyone' })
  editable!: false;
  @ApiProperty({ type: [FollowerItemDto] }) items!: FollowerItemDto[];
  @ApiProperty({ example: false }) complete!: boolean;
  @ApiProperty({ type: FollowerProgressDto }) progress!: FollowerProgressDto;
}

export function toPersonSummaryDto(s: PersonSummary): PersonSummaryDto {
  return {
    person_ref: s.personRef,
    linked: s.linked,
    stage: s.stage,
    level: s.level,
    part: s.part,
    streak: s.streak,
    longest_streak: s.longestStreak,
    tree: s.tree,
    complete_days_7d: s.completeDays7d,
    complete_days_30d: s.completeDays30d,
    medals: s.medals,
    last_confession: s.lastConfession,
    last_communion: s.lastCommunion,
    needs_encouragement: s.needsEncouragement,
  };
}

export function toFollowerDayDto(d: FollowerDay): FollowerDayDto {
  const p = d.progress;
  return {
    day: d.day,
    editable: false,
    items: d.items.map((i) => ({
      key: i.key,
      type: i.type,
      target: i.target,
      value: i.value,
      core: i.core,
    })),
    complete: d.complete,
    progress: {
      streak: p.streak,
      longest_streak: p.longestStreak,
      level: p.level,
      part: p.part,
      complete_days: p.completeDays,
      days_needed: p.daysNeeded,
      tree: {
        stage: p.tree.stage,
        thirsty: p.tree.thirsty,
        fruits: p.tree.fruits,
        branches: p.tree.branches,
        dead: p.tree.dead,
        planted_on: p.tree.plantedOn,
      },
    },
  };
}
