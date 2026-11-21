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

export class DayTreeDto {
  @ApiProperty({ example: 3, description: '0 before the first complete day plants it' })
  stage!: number;
  @ApiProperty({ example: false, description: 'Yesterday was missed: show the thirsty tree' })
  thirsty!: boolean;
  @ApiProperty({ example: 2 }) fruits!: number;
  @ApiProperty({ example: 1 }) branches!: number;
  @ApiProperty({
    example: false,
    description: 'Too many missed days: the next complete day plants a new one',
  })
  dead!: boolean;
  @ApiProperty({ type: String, nullable: true, example: '2026-10-01' }) planted_on!: string | null;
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
    tree: {
      stage: progress.tree.stage,
      thirsty: progress.tree.thirsty,
      fruits: progress.tree.fruits,
      branches: progress.tree.branches,
      dead: progress.tree.dead,
      planted_on: progress.tree.plantedOn,
    },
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
