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

/** A rule already set to start later: who set it, from when, and what it holds. */
export class UpcomingRuleDto {
  @ApiProperty({ enum: ['program', 'personal'], example: 'personal' })
  source!: 'program' | 'personal';
  @ApiProperty({ type: RuleSetByDto }) set_by!: RuleSetByDto;
  @ApiProperty({ example: '2026-12-01', description: 'YYYY-MM-DD, after today' })
  effective_date!: string;
  @ApiProperty({ type: [RuleWeekdayDto] }) weekdays!: RuleWeekdayDto[];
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
  @ApiProperty({
    type: UpcomingRuleDto,
    nullable: true,
    description:
      'The next rule already set to start after today («قانون جديد من …»); null when none',
  })
  upcoming!: UpcomingRuleDto | null;
}

function weekdaysDto(weekdays: RuleView['weekdays']): RuleWeekdayDto[] {
  return weekdays.map((w) => ({
    weekday: w.weekday,
    items: w.items.map((i) => ({ key: i.key, type: i.type, target: i.target, core: i.core })),
  }));
}

export function toRuleDto(rule: RuleView): RuleDto {
  const u = rule.upcoming;
  return {
    source: rule.source,
    set_by: { kind: rule.setBy.kind, account_id: rule.setBy.accountId },
    effective_date: rule.effectiveDate,
    weekdays: weekdaysDto(rule.weekdays),
    upcoming: u
      ? {
          source: u.source,
          set_by: { kind: u.setBy.kind, account_id: u.setBy.accountId },
          effective_date: u.effectiveDate,
          weekdays: weekdaysDto(u.weekdays),
        }
      : null,
  };
}
