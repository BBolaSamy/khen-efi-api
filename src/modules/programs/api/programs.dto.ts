import { ApiProperty } from '@nestjs/swagger';
import type { ProgramVersion } from '../application/programs.service';

export class ProgramItemDto {
  @ApiProperty({ example: 'bible' })
  key!: string;

  @ApiProperty({ enum: ['check', 'count'], example: 'count' })
  type!: 'check' | 'count';

  @ApiProperty({ example: 2, description: 'Value that fills the item for a day' })
  target!: number;

  @ApiProperty({ example: true, description: 'Core items decide whether a day is complete' })
  core!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    example: '06:00',
    description:
      "The stage's default push reminder time, Cairo on the hour (version 4); absent or null: none. The profile's own time is in GET .../item-reminders",
  })
  reminder_time?: string | null;

  @ApiProperty({
    required: false,
    enum: ['metanoias', 'fasts'],
    example: 'fasts',
    description:
      "The church's calendar decides its days: metanoias, never on a Saturday or Sunday; fasts, " +
      'only on a day the church fasts (never a Saturday or Sunday but Holy Saturday). The day ' +
      'response already leaves it out on other days. Absent: every day of the rule',
  })
  calendar?: 'metanoias' | 'fasts';
}

export class ProgramLevelsDto {
  @ApiProperty({ example: 8 }) count!: number;
  @ApiProperty({ example: 3 }) parts_per_level!: number;
  @ApiProperty({ example: 120, description: 'Complete days needed to finish one part' })
  days_per_part!: number;
  @ApiProperty({ type: [String], example: ['المستوى الأول', 'المستوى الثاني'] }) names!: string[];
}

export class TreeStageDto {
  @ApiProperty({ example: 1 }) stage!: number;
  @ApiProperty({ example: 'seed', description: 'The shape the app draws' }) name!: string;
  @ApiProperty({ example: 1, description: 'Step within the shape' }) part!: number;
  @ApiProperty({ example: 2, description: 'Steps of the shape' }) parts!: number;
  @ApiProperty({ example: 1, description: 'Closed complete days this stage starts from' })
  from_complete_days!: number;
  @ApiProperty({ example: 7, description: 'Days this stage lasts without water' })
  endures_days!: number;
}

export class ProgramTreeDto {
  @ApiProperty({ type: [TreeStageDto], description: 'Thirty stages (version 5)' })
  stages!: TreeStageDto[];
  @ApiProperty({ example: 15, description: 'Thirst levels: 1 watered, the last one dead' })
  thirst_levels!: number;
  @ApiProperty({ example: 0, description: 'Always 0 since version 5: fruit is a stage now' })
  fruit_after_streak!: number;
  @ApiProperty({ example: 0, description: 'Always 0 since version 5: no branches' })
  branch_every_complete_days!: number;
  @ApiProperty({ example: 1, description: 'Thirst starts when one missed day closes' })
  thirsty_after_missed_days!: number;
  @ApiProperty({
    example: 8,
    description:
      "Since version 5 each stage lasts its own endures_days; this is the first stage's, in missed days",
  })
  dies_after_missed_days!: number;
}

export class StreakMilestonesDto {
  @ApiProperty({ type: [Number], example: [5, 15, 25] }) first!: number[];
  @ApiProperty({ example: 10, description: 'After the last "first" milestone, one every N days' })
  every!: number;
}

export class ProgramStreakDto {
  @ApiProperty({ type: [String], example: ['prayer_prime', 'prayer_compline', 'bible'] })
  counted_items!: string[];
  @ApiProperty({ type: StreakMilestonesDto }) milestones!: StreakMilestonesDto;
}

/** A program's current version. Cache it by ETag. */
export class ProgramDto {
  @ApiProperty({ example: '01937000-0000-7000-8000-000000001001' }) id!: string;
  @ApiProperty({ example: 'primary' }) stage!: string;
  @ApiProperty({ example: 'skin_primary', description: 'Which skin package draws this stage' })
  skin!: string;
  @ApiProperty({ example: 1 }) version!: number;
  @ApiProperty({ description: 'Id of this immutable version' }) version_id!: string;
  @ApiProperty({ type: [ProgramItemDto] }) items!: ProgramItemDto[];
  @ApiProperty({ type: ProgramLevelsDto }) levels!: ProgramLevelsDto;
  @ApiProperty({ type: ProgramTreeDto }) tree!: ProgramTreeDto;
  @ApiProperty({ type: ProgramStreakDto }) streak!: ProgramStreakDto;
}

export function toProgramDto(v: ProgramVersion): ProgramDto {
  return {
    id: v.programId,
    stage: v.stage,
    skin: v.skin,
    version: v.version,
    version_id: v.id,
    items: v.definition.items,
    levels: v.definition.levels,
    tree: v.definition.tree,
    streak: v.definition.streak,
  };
}
