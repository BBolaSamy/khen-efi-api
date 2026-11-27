import { ApiProperty } from '@nestjs/swagger';
import type { MedalView } from '../application/medals.service';

export class MedalConditionDto {
  @ApiProperty({
    enum: ['longest_streak', 'complete_days', 'tree_stage', 'fruits', 'level'],
    example: 'longest_streak',
  })
  type!: string;
  @ApiProperty({ example: 30 }) at_least!: number;
}

export class EarnedMedalDto {
  @ApiProperty({ example: 'streak_7', description: 'Name and art live in the app, by key' })
  key!: string;
  @ApiProperty({ example: 'streak' }) category!: string;
  @ApiProperty({ enum: ['bronze', 'silver', 'gold', 'diamond'], example: 'bronze' }) grade!: string;
  @ApiProperty({ example: '2026-11-21' }) awarded_on!: string;
}

export class MedalProgressDto {
  @ApiProperty({ example: 47, description: 'Where the profile is now, capped at the goal' })
  value!: number;
  @ApiProperty({ example: 60 }) goal!: number;
}

export class LockedMedalDto {
  @ApiProperty({ example: 'streak_30' }) key!: string;
  @ApiProperty({ example: 'streak' }) category!: string;
  @ApiProperty({ enum: ['bronze', 'silver', 'gold', 'diamond'], example: 'silver' }) grade!: string;
  @ApiProperty({ type: MedalConditionDto, description: 'What earns it' })
  condition!: MedalConditionDto;
  @ApiProperty({
    type: MedalProgressDto,
    nullable: true,
    description: 'How far the profile is: «لحد دلوقتي ٤٧ من ٦٠»',
  })
  progress!: MedalProgressDto | null;
}

export class MedalsDto {
  @ApiProperty({ type: [EarnedMedalDto] }) earned!: EarnedMedalDto[];
  @ApiProperty({ type: [LockedMedalDto] }) locked!: LockedMedalDto[];
}

export function toMedalsDto(medals: MedalView[]): MedalsDto {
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
