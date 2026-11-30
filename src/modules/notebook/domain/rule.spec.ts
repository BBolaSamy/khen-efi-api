import type { ItemRule } from './day';
import {
  defaultWeekdays,
  nextRuleVersion,
  itemsForDay,
  RuleVersionData,
  ruleProblems,
  ruleVersionFor,
  weekdayOf,
  Weekdays,
} from './rule';

const program: ItemRule[] = [
  { key: 'prayer_prime', type: 'check', target: 1, core: true },
  { key: 'bible', type: 'count', target: 2, core: true },
  { key: 'fasting', type: 'check', target: 1, core: false },
];

const version = (id: string, effectiveDate: string, createdAt: string): RuleVersionData => ({
  id,
  effectiveDate,
  weekdays: defaultWeekdays(program),
  createdAt: new Date(createdAt),
});

describe('the rule of a day', () => {
  it('knows the weekday of a date (0 = Sunday)', () => {
    expect(weekdayOf('2026-11-22')).toBe(0); // a Sunday
    expect(weekdayOf('2026-11-25')).toBe(3); // Wednesday
    expect(weekdayOf('2026-11-28')).toBe(6); // Saturday
  });

  it('takes the latest version effective on or before the day', () => {
    const versions = [
      version('a', '2026-11-01', '2026-10-30T10:00:00Z'),
      version('b', '2026-11-20', '2026-11-19T10:00:00Z'),
    ];
    expect(ruleVersionFor('2026-10-31', versions)).toBeNull();
    expect(ruleVersionFor('2026-11-01', versions)?.id).toBe('a');
    expect(ruleVersionFor('2026-11-19', versions)?.id).toBe('a');
    expect(ruleVersionFor('2026-11-20', versions)?.id).toBe('b');
    expect(ruleVersionFor('2026-12-25', versions)?.id).toBe('b');
  });

  it('prefers the most recently created of two versions starting the same day', () => {
    const versions = [
      version('later', '2026-11-20', '2026-11-19T12:00:00Z'),
      version('earlier', '2026-11-20', '2026-11-19T09:00:00Z'),
    ];
    expect(ruleVersionFor('2026-11-21', versions)?.id).toBe('later');
  });

  it("uses the program's items when there is no personal rule", () => {
    expect(itemsForDay('2026-11-22', program, null)).toEqual(program);
  });

  it("takes the weekday's items and targets, typed by the program", () => {
    const weekdays: Weekdays = defaultWeekdays(program);
    weekdays[5] = [
      { key: 'bible', target: 4 },
      { key: 'fasting', target: 1 },
    ]; // Friday: more Bible, fasting
    weekdays[0] = [{ key: 'prayer_prime', target: 1 }]; // Sunday: prime only
    expect(itemsForDay('2026-11-27', program, weekdays)).toEqual([
      { key: 'bible', type: 'count', target: 4, core: true },
      { key: 'fasting', type: 'check', target: 1, core: false },
    ]);
    expect(itemsForDay('2026-11-22', program, weekdays).map((i) => i.key)).toEqual([
      'prayer_prime',
    ]);
  });
});

describe('validating a rule', () => {
  it('accepts the default rule', () => {
    expect(ruleProblems(defaultWeekdays(program), program)).toEqual([]);
  });

  it('refuses items outside the program, bad targets, duplicates, and a wrong week', () => {
    const weekdays = defaultWeekdays(program);
    weekdays[1] = [
      { key: 'psalm', target: 1 },
      { key: 'bible', target: 0 },
      { key: 'prayer_prime', target: 2 },
      { key: 'fasting', target: 1 },
      { key: 'fasting', target: 1 },
    ];
    expect(ruleProblems(weekdays, program)).toEqual([
      'weekday 1: psalm is not an item of the program',
      'weekday 1: bible needs a target of at least 1',
      'weekday 1: prayer_prime is a check, its target is 1',
      'weekday 1: fasting appears twice',
    ]);
    expect(ruleProblems(weekdays.slice(0, 6), program)).toEqual(['a rule has 7 weekdays']);
  });
});

describe('the rule that starts later (S-087)', () => {
  const v = (id: string, effectiveDate: string, at: string) => ({
    id,
    effectiveDate,
    weekdays: [] as never,
    createdAt: new Date(at),
  });

  it('is the earliest version after today, the latest written on that date', () => {
    const versions = [
      v('past', '2026-11-20', '2026-11-20T08:00:00Z'),
      v('today', '2026-11-30', '2026-11-30T08:00:00Z'),
      v('later', '2026-12-10', '2026-11-30T09:00:00Z'),
      v('next-first', '2026-12-01', '2026-11-30T09:00:00Z'),
      v('next-second', '2026-12-01', '2026-11-30T10:00:00Z'),
    ];
    expect(nextRuleVersion('2026-11-30', versions)?.id).toBe('next-second');
    expect(nextRuleVersion('2026-12-10', versions)).toBeNull();
  });
});
