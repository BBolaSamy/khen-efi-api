import { ApiProperty } from '@nestjs/swagger';
import type { DayView } from '../application/notebook.service';

export class DayItemDto {
  @ApiProperty({ example: 'bible' }) key!: string;
  @ApiProperty({ enum: ['check', 'count'], example: 'count' }) type!: 'check' | 'count';
  @ApiProperty({ example: 2 }) target!: number;
  @ApiProperty({ example: 1, description: 'What is marked for this day; 0 when unmarked' })
  value!: number;
  @ApiProperty({ example: true }) core!: boolean;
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
    progress: {
      streak: view.progress.streak,
      longest_streak: view.progress.longestStreak,
      level: view.progress.level,
      part: view.progress.part,
      complete_days: view.progress.completeDays,
      days_needed: view.progress.daysNeeded,
    },
  };
}
