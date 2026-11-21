import { ApiProperty } from '@nestjs/swagger';
import type { RuleView } from '../application/notebook.service';

export class RuleItemDto {
  @ApiProperty({ example: 'bible' }) key!: string;
  @ApiProperty({ enum: ['check', 'count'], example: 'count' }) type!: 'check' | 'count';
  @ApiProperty({ example: 2 }) target!: number;
  @ApiProperty({ example: true }) core!: boolean;
}

export class RuleWeekdayDto {
  @ApiProperty({ example: 0, description: '0 = Sunday ... 6 = Saturday' }) weekday!: number;
  @ApiProperty({ type: [RuleItemDto] }) items!: RuleItemDto[];
}

export class RuleSetByDto {
  @ApiProperty({ enum: ['program', 'account'], example: 'account' })
  kind!: 'program' | 'account';
  @ApiProperty({ type: String, nullable: true, example: null }) account_id!: string | null;
}

/** The rule in force today, who set it and since when. */
export class RuleDto {
  @ApiProperty({
    enum: ['program', 'personal'],
    example: 'program',
    description: "program: the stage's default rule; personal: set for this profile",
  })
  source!: 'program' | 'personal';
  @ApiProperty({ type: RuleSetByDto }) set_by!: RuleSetByDto;
  @ApiProperty({ type: String, nullable: true, example: null, description: 'YYYY-MM-DD' })
  effective_date!: string | null;
  @ApiProperty({ type: [RuleWeekdayDto] }) weekdays!: RuleWeekdayDto[];
}

export function toRuleDto(rule: RuleView): RuleDto {
  return {
    source: rule.source,
    set_by: { kind: rule.setBy.kind, account_id: rule.setBy.accountId },
    effective_date: rule.effectiveDate,
    weekdays: rule.weekdays.map((w) => ({
      weekday: w.weekday,
      items: w.items.map((i) => ({ key: i.key, type: i.type, target: i.target, core: i.core })),
    })),
  };
}
