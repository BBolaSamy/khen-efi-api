import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import type { DayView, ProgressBlock } from '../application/notebook.service';

export class DayItemDto {
  @ApiProperty({ example: 'bible' }) key!: string;
  @ApiProperty({ enum: ['check', 'count'], example: 'count' }) type!: 'check' | 'count';
  @ApiProperty({ example: 2 }) target!: number;
  @ApiProperty({ example: 1, description: 'What is marked for this day; 0 when unmarked' })
  value!: number;
  @ApiProperty({ example: true }) core!: boolean;
}

/** A day of a range: no items, only how it went. */
export class DayStatusDto {
  @ApiProperty({ example: '2026-11-24' }) day!: string;
  @ApiProperty({ example: true, description: 'A complete day (the tree drank)' })
  complete!: boolean;
  @ApiProperty({ example: true, description: 'At least one item was marked' }) marked!: boolean;
}

export class DayStatusListDto {
  @ApiProperty({ type: [DayStatusDto], description: 'Every day from `from` to `to`, in order' })
  items!: DayStatusDto[];
}

export const THIRST_STATES = ['none', 'watered', 'thirsty', 'wilting', 'last_day', 'dead'] as const;

/** The tree's thirst, counted by the hour from the close of the first missed day. */
export class DayTreeThirstDto {
  @ApiProperty({
    example: 3,
    description:
      '0 with no tree, 1 watered, then up to 15 (dead): floor(hours / (endures_days x 24) x 14) + 1',
  })
  level!: number;
  @ApiProperty({
    enum: THIRST_STATES,
    example: 'thirsty',
    description:
      'By time, not by level: thirsty in the first 24 hours, last_day in the 24 hours before it dies, wilting between',
  })
  state!: (typeof THIRST_STATES)[number];
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 26,
    description:
      'Whole hours since thirst started; 0 when watered; null with no tree or a dead one',
  })
  hours!: number | null;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-11-26T22:00:00.000Z',
    description: 'When thirst started: the midnight (Cairo) that closed a day left incomplete',
  })
  since!: string | null;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-03T22:00:00.000Z',
    description: 'When it dies unless a day is completed before',
  })
  dies_at!: string | null;
}

export class DayTreeDto {
  @ApiProperty({
    example: 3,
    description:
      '1 to 30; 0 before the first complete day plants it. Changes only when a day closes at midnight (Cairo)',
  })
  stage!: number;
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'sprout',
    description:
      'The shape to draw: seed, sprout, seedling, young_tree, leafy_tree, big_tree, fruiting_tree, perennial_tree',
  })
  shape!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 1, description: 'Step within the shape' })
  shape_part!: number | null;
  @ApiProperty({ type: Number, nullable: true, example: 3, description: 'Steps of the shape' })
  shape_parts!: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 7,
    description: 'Days this stage lasts without water',
  })
  endures_days!: number | null;
  @ApiProperty({ example: 3, description: 'Closed complete days of this tree' })
  days_on_tree!: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 5,
    description: 'Closed complete days the next stage starts from; null on the last stage',
  })
  next_stage_from!: number | null;
  @ApiProperty({ type: DayTreeThirstDto }) thirst!: DayTreeThirstDto;
  @ApiProperty({
    example: false,
    description: 'Thirst has started (thirst.state is thirsty, wilting or last_day)',
  })
  thirsty!: boolean;
  @ApiProperty({ example: 0, description: 'Always 0: fruit is a stage now (fruiting_tree)' })
  fruits!: number;
  @ApiProperty({ example: 0, description: 'Always 0 since the tree rules of 27 November 2026' })
  branches!: number;
  @ApiProperty({
    example: false,
    description: 'Its days without water ran out: the next complete day plants a new seed',
  })
  dead!: boolean;
  @ApiProperty({ type: String, nullable: true, example: '2026-10-01' }) planted_on!: string | null;
}

/** The tree block of a progress response, from the view progress worked out. */
export function toTreeDto(tree: ProgressBlock['tree']): DayTreeDto {
  return {
    stage: tree.stage,
    shape: tree.shape,
    shape_part: tree.shapePart,
    shape_parts: tree.shapeParts,
    endures_days: tree.enduresDays,
    days_on_tree: tree.daysOnTree,
    next_stage_from: tree.nextStageFrom,
    thirst: {
      level: tree.thirst.level,
      state: tree.thirst.state,
      hours: tree.thirst.hours,
      since: tree.thirst.since?.toISOString() ?? null,
      dies_at: tree.thirst.diesAt?.toISOString() ?? null,
    },
    thirsty: tree.thirsty,
    fruits: tree.fruits,
    branches: tree.branches,
    dead: tree.dead,
    planted_on: tree.plantedOn,
  };
}

export class DayProgressDto {
  @ApiProperty({ example: 12, description: 'Days in a row, alive if today or yesterday counted' })
  streak!: number;
  @ApiProperty({ example: 21 }) longest_streak!: number;
  @ApiProperty({ example: 2 }) level!: number;
  @ApiProperty({ example: 1 }) part!: number;
  @ApiProperty({ example: 47, description: 'Complete days counted toward the current part' })
  complete_days!: number;
  @ApiProperty({ example: 120, description: 'Complete days the part needs' })
  days_needed!: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 15,
    description: 'Set when this mark made the streak reach a milestone: celebrate it',
  })
  streak_milestone!: number | null;
  @ApiProperty({ type: DayTreeDto }) tree!: DayTreeDto;
}

/** One day of the notebook: everything the screen draws. The app calculates nothing. */
export class DayDto {
  @ApiProperty({ example: '2026-11-21', description: 'Calendar date in Africa/Cairo' })
  day!: string;
  @ApiProperty({ example: true, description: 'Whether marks are accepted for this day' })
  editable!: boolean;
  @ApiProperty({ type: [DayItemDto] }) items!: DayItemDto[];
  @ApiProperty({ example: false }) complete!: boolean;
  @ApiProperty({ type: DayProgressDto }) progress!: DayProgressDto;
}

export function toProgressDto(progress: ProgressBlock): DayProgressDto {
  return {
    streak: progress.streak,
    longest_streak: progress.longestStreak,
    level: progress.level,
    part: progress.part,
    complete_days: progress.completeDays,
    days_needed: progress.daysNeeded,
    streak_milestone: progress.streakMilestone,
    tree: toTreeDto(progress.tree),
  };
}

export function toDayDto(view: DayView): DayDto {
  return {
    day: view.day,
    editable: view.editable,
    items: view.items.map((i) => ({
      key: i.key,
      type: i.type,
      target: i.target,
      value: i.value,
      core: i.core,
    })),
    complete: view.complete,
    progress: toProgressDto(view.progress),
  };
}

export class MarkRequestDto {
  @ApiProperty({
    example: '0193a7c2-9b1e-7c3a-9f00-1b2c3d4e5f61',
    description: 'Made by the app per mark; send the same one again when retrying',
  })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'bible', description: "An item key of that day's rule" })
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{0,40}$/, { message: 'item must be an item key' })
  item!: string;

  @ApiProperty({ example: 2, description: 'New value; above the target counts as the target' })
  @IsInt()
  @Min(0)
  @Max(10000)
  value!: number;
}
