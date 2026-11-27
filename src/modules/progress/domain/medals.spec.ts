import { isMet, MedalDefinition, MedalFacts, newlyEarned, progressToward } from './medals';

const def = (
  key: string,
  type: MedalDefinition['condition']['type'],
  at_least: number,
  sortOrder = 0,
): MedalDefinition => ({
  key,
  category: type,
  grade: 'bronze',
  condition: { type, at_least },
  sortOrder,
});

const facts: MedalFacts = { longestStreak: 9, completeDays: 12, treeStage: 2, fruits: 1, level: 1 };

describe('medal conditions (data, not E3traf)', () => {
  it('compares each condition with the matching fact', () => {
    expect(isMet({ type: 'longest_streak', at_least: 7 }, facts)).toBe(true);
    expect(isMet({ type: 'longest_streak', at_least: 30 }, facts)).toBe(false);
    expect(isMet({ type: 'complete_days', at_least: 12 }, facts)).toBe(true);
    expect(isMet({ type: 'tree_stage', at_least: 3 }, facts)).toBe(false);
    expect(isMet({ type: 'fruits', at_least: 1 }, facts)).toBe(true);
    expect(isMet({ type: 'level', at_least: 2 }, facts)).toBe(false);
  });

  it('never matches an unknown condition type', () => {
    expect(isMet({ type: 'unknown' as never, at_least: 0 }, facts)).toBe(false);
  });

  it('gives only medals not held yet, in display order', () => {
    const defs = [
      def('complete_10', 'complete_days', 10, 20),
      def('streak_7', 'longest_streak', 7, 10),
      def('streak_30', 'longest_streak', 30, 11),
    ];
    expect(newlyEarned(defs, new Set(), facts).map((d) => d.key)).toEqual([
      'streak_7',
      'complete_10',
    ]);
    expect(newlyEarned(defs, new Set(['streak_7']), facts).map((d) => d.key)).toEqual([
      'complete_10',
    ]);
  });
});

describe('progressToward', () => {
  const facts = { longestStreak: 12, completeDays: 47, treeStage: 9, fruits: 0, level: 2 };

  it('is the value now against the goal ("47 of 60")', () => {
    expect(progressToward({ type: 'complete_days', at_least: 60 }, facts)).toEqual({
      value: 47,
      goal: 60,
    });
  });

  it('never goes past the goal', () => {
    expect(progressToward({ type: 'longest_streak', at_least: 7 }, facts)).toEqual({
      value: 7,
      goal: 7,
    });
  });
});
