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
  @ApiProperty({ example: 'seed' }) name!: string;
  @ApiProperty({ example: 0 }) from_complete_days!: number;
}

export class ProgramTreeDto {
  @ApiProperty({ type: [TreeStageDto] }) stages!: TreeStageDto[];
  @ApiProperty({ example: 7, description: 'Complete days in a row that give a fruit' })
  fruit_after_streak!: number;
  @ApiProperty({ example: 30, description: 'A new branch every N complete days on the tree' })
  branch_every_complete_days!: number;
  @ApiProperty({ example: 1, description: 'Thirsty after this many missed days in a row' })
  thirsty_after_missed_days!: number;
  @ApiProperty({ example: 7, description: 'The tree dies after this many missed days in a row' })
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
