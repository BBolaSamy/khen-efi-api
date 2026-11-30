import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDateString,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { FollowerDay } from '../../../platform/ports/notebook-reader';
import type { MedalView } from '../../progress';
import type { PersonSummary, RuleForFollower } from '../application/people-follow.service';

const THIRST_STATES = ['none', 'watered', 'thirsty', 'wilting', 'last_day', 'dead'] as const;

export class SummaryTreeDto {
  @ApiProperty({ example: 3, description: '1 to 30; 0 before the first complete day' })
  stage!: number;
  @ApiProperty({ example: false }) thirsty!: boolean;
  @ApiProperty({ enum: THIRST_STATES, example: 'watered' }) thirst_state!: string;
  @ApiProperty({ example: 1, description: '0 with no tree, 1 watered, up to 15 (dead)' })
  thirst_level!: number;
}

/** A day of a followed person's range: how it went, no items. */
export class FollowerDayStatusDto {
  @ApiProperty({ example: '2026-11-24' }) day!: string;
  @ApiProperty({ example: true }) complete!: boolean;
  @ApiProperty({ example: true }) marked!: boolean;
}

export class FollowerDayStatusListDto {
  @ApiProperty({ type: [FollowerDayStatusDto] }) items!: FollowerDayStatusDto[];
}

export class FollowerMedalConditionDto {
  @ApiProperty({ example: 'complete_days' }) type!: string;
  @ApiProperty({ example: 60 }) at_least!: number;
}

export class FollowerMedalProgressDto {
  @ApiProperty({ example: 47 }) value!: number;
  @ApiProperty({ example: 60 }) goal!: number;
}

export class FollowerEarnedMedalDto {
  @ApiProperty({ example: 'streak_7' }) key!: string;
  @ApiProperty({ example: 'streak' }) category!: string;
  @ApiProperty({ example: 'bronze' }) grade!: string;
  @ApiProperty({ example: '2026-11-21' }) awarded_on!: string;
}

export class FollowerLockedMedalDto {
  @ApiProperty({ example: 'complete_10' }) key!: string;
  @ApiProperty({ example: 'complete_days' }) category!: string;
  @ApiProperty({ example: 'bronze' }) grade!: string;
  @ApiProperty({ type: FollowerMedalConditionDto }) condition!: FollowerMedalConditionDto;
  @ApiProperty({ type: FollowerMedalProgressDto, nullable: true })
  progress!: FollowerMedalProgressDto | null;
}

/** The person's medals as a follower sees them (no sharing). */
export class FollowerMedalsDto {
  @ApiProperty({ type: [FollowerEarnedMedalDto] }) earned!: FollowerEarnedMedalDto[];
  @ApiProperty({ type: [FollowerLockedMedalDto] }) locked!: FollowerLockedMedalDto[];
}

export function toFollowerMedalsDto(medals: MedalView[]): FollowerMedalsDto {
  return {
    earned: medals
      .filter((m) => m.awardedOn !== null)
      .map((m) => ({ key: m.key, category: m.category, grade: m.grade, awarded_on: m.awardedOn! })),
    locked: medals
      .filter((m) => m.awardedOn === null)
      .map((m) => ({
        key: m.key,
        category: m.category,
        grade: m.grade,
        condition: { type: m.condition.type, at_least: m.condition.at_least },
        progress: m.progress,
      })),
  };
}

/** Optional ways for the servant to reach the person (owner, 27 November 2026). */
export class PersonContactDto {
  @ApiProperty({ type: String, nullable: true, example: '2013-06-18' }) birth_date!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '+201012345678' }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true, example: null }) father_phone!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '+201001234567' })
  mother_phone!: string | null;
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
  @ApiProperty({
    type: PersonContactDto,
    nullable: true,
    description:
      'Optional: the birth date, and the numbers the person wrote when joining from the class ' +
      'link (Church Admin numbers are never kept). Null when not linked',
  })
  contact!: PersonContactDto | null;
}

export class FollowerItemDto {
  @ApiProperty({ example: 'bible' }) key!: string;
  @ApiProperty({ enum: ['check', 'count'], example: 'count' }) type!: string;
  @ApiProperty({ example: 2 }) target!: number;
  @ApiProperty({ example: 1 }) value!: number;
  @ApiProperty({ example: true }) core!: boolean;
}

export class FollowerThirstDto {
  @ApiProperty({ example: 3 }) level!: number;
  @ApiProperty({ enum: THIRST_STATES, example: 'thirsty' }) state!: string;
  @ApiProperty({ type: Number, nullable: true, example: 26 }) hours!: number | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) since!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) dies_at!: string | null;
}

/** The same tree block as the owner's day (notebook's DayTreeDto). */
export class FollowerTreeDto {
  @ApiProperty({ example: 3 }) stage!: number;
  @ApiProperty({ type: String, nullable: true, example: 'sprout' }) shape!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 1 }) shape_part!: number | null;
  @ApiProperty({ type: Number, nullable: true, example: 3 }) shape_parts!: number | null;
  @ApiProperty({ type: Number, nullable: true, example: 7 }) endures_days!: number | null;
  @ApiProperty({ example: 3 }) days_on_tree!: number;
  @ApiProperty({ type: Number, nullable: true, example: 5 }) next_stage_from!: number | null;
  @ApiProperty({ type: FollowerThirstDto }) thirst!: FollowerThirstDto;
  @ApiProperty({ example: false }) thirsty!: boolean;
  @ApiProperty({ example: 0, description: 'Always 0 since the tree rules of 27 November 2026' })
  fruits!: number;
  @ApiProperty({ example: 0, description: 'Always 0 since the tree rules of 27 November 2026' })
  branches!: number;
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
    tree: s.tree && {
      stage: s.tree.stage,
      thirsty: s.tree.thirsty,
      thirst_state: s.tree.thirstState,
      thirst_level: s.tree.thirstLevel,
    },
    complete_days_7d: s.completeDays7d,
    complete_days_30d: s.completeDays30d,
    medals: s.medals,
    last_confession: s.lastConfession,
    last_communion: s.lastCommunion,
    needs_encouragement: s.needsEncouragement,
    contact: s.contact && {
      birth_date: s.contact.birthDate,
      phone: s.contact.phone,
      father_phone: s.contact.fatherPhone,
      mother_phone: s.contact.motherPhone,
    },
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
        shape: p.tree.shape,
        shape_part: p.tree.shapePart,
        shape_parts: p.tree.shapeParts,
        endures_days: p.tree.enduresDays,
        days_on_tree: p.tree.daysOnTree,
        next_stage_from: p.tree.nextStageFrom,
        thirst: {
          level: p.tree.thirst.level,
          state: p.tree.thirst.state,
          hours: p.tree.thirst.hours,
          since: p.tree.thirst.since?.toISOString() ?? null,
          dies_at: p.tree.thirst.diesAt?.toISOString() ?? null,
        },
        thirsty: p.tree.thirsty,
        fruits: p.tree.fruits,
        branches: p.tree.branches,
        dead: p.tree.dead,
        planted_on: p.tree.plantedOn,
      },
    },
  };
}

export class RuleItemViewDto {
  @ApiProperty({ example: 'bible' }) key!: string;
  @ApiProperty({ enum: ['check', 'count'], example: 'count' }) type!: string;
  @ApiProperty({ example: 2 }) target!: number;
  @ApiProperty({ example: true }) core!: boolean;
}

export class RuleWeekdayViewDto {
  @ApiProperty({ example: 0, description: '0 = Sunday ... 6 = Saturday' }) weekday!: number;
  @ApiProperty({ type: [RuleItemViewDto] }) items!: RuleItemViewDto[];
}

export class RuleSetByViewDto {
  @ApiProperty({ enum: ['program', 'account'], example: 'account' }) kind!: string;
  @ApiProperty({ nullable: true, example: 'بيشوي سمير حنا', description: 'Who set it' })
  name!: string | null;
}

export class FollowerUpcomingRuleDto {
  @ApiProperty({ enum: ['program', 'personal'], example: 'personal' }) source!: string;
  @ApiProperty({ type: RuleSetByViewDto }) set_by!: RuleSetByViewDto;
  @ApiProperty({ example: '2026-12-01', description: 'After today' }) effective_date!: string;
  @ApiProperty({ type: [RuleWeekdayViewDto] }) weekdays!: RuleWeekdayViewDto[];
}

/** The Rule screen: the rule in force, who set it and since when, and what may be chosen. */
export class FollowerRuleDto {
  @ApiProperty({ enum: ['program', 'personal'], example: 'personal' }) source!: string;
  @ApiProperty({ type: RuleSetByViewDto }) set_by!: RuleSetByViewDto;
  @ApiProperty({ nullable: true, example: '2026-11-22' }) effective_date!: string | null;
  @ApiProperty({ type: [RuleWeekdayViewDto] }) weekdays!: RuleWeekdayViewDto[];
  @ApiProperty({
    type: [RuleItemViewDto],
    description: "The stage's items with their default targets: the only items a rule may hold",
  })
  offered_items!: RuleItemViewDto[];
  @ApiProperty({
    type: FollowerUpcomingRuleDto,
    nullable: true,
    description: 'The next rule already set to start after today; null when none',
  })
  upcoming!: FollowerUpcomingRuleDto | null;
}

export class RuleEntryDto {
  @ApiProperty({ example: 'bible' })
  @IsString()
  @Length(1, 64)
  key!: string;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(1)
  @Max(1000)
  target!: number;
}

export class RuleWeekdayInputDto {
  @ApiProperty({ example: 0, description: '0 = Sunday ... 6 = Saturday' })
  @IsInt()
  @Min(0)
  @Max(6)
  weekday!: number;

  @ApiProperty({ type: [RuleEntryDto], description: 'Empty: nothing that weekday' })
  @ValidateNested({ each: true })
  @Type(() => RuleEntryDto)
  @ArrayMaxSize(50)
  items!: RuleEntryDto[];
}

export class SetRuleDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: '2026-11-22', description: 'Today or later; past days keep their rule' })
  @IsDateString({ strict: true })
  @Length(10, 10)
  effective_date!: string;

  @ApiProperty({ type: [RuleWeekdayInputDto], description: 'All seven weekdays' })
  @ValidateNested({ each: true })
  @Type(() => RuleWeekdayInputDto)
  @ArrayMinSize(7)
  @ArrayMaxSize(7)
  weekdays!: RuleWeekdayInputDto[];
}

export function toFollowerRuleDto(r: RuleForFollower): FollowerRuleDto {
  const pick = (i: { key: string; type: string; target: number; core: boolean }) => ({
    key: i.key,
    type: i.type,
    target: i.target,
    core: i.core,
  });
  return {
    source: r.source,
    set_by: { kind: r.setByAccountId ? 'account' : 'program', name: r.setByName },
    effective_date: r.effectiveDate,
    weekdays: r.weekdays.map((w) => ({ weekday: w.weekday, items: w.items.map(pick) })),
    offered_items: r.offered.map(pick),
    upcoming: r.upcoming
      ? {
          source: r.upcoming.source,
          set_by: {
            kind: r.upcoming.setByAccountId ? 'account' : 'program',
            name: r.upcoming.setByName,
          },
          effective_date: r.upcoming.effectiveDate,
          weekdays: r.upcoming.weekdays.map((w) => ({
            weekday: w.weekday,
            items: w.items.map(pick),
          })),
        }
      : null,
  };
}

export class SetLevelDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  @Max(100)
  level!: number;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  @Max(100)
  part!: number;
}

export class LevelDto {
  @ApiProperty({ example: 2 }) level!: number;
  @ApiProperty({ example: 1 }) part!: number;
  @ApiProperty({ example: '2026-11-22', description: 'The new part counts from this day' })
  level_since!: string;
  @ApiProperty({ example: 0 }) complete_days!: number;
  @ApiProperty({ example: 120 }) days_needed!: number;
}
