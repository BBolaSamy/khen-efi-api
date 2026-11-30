import { addDays } from '../../../platform/time/day';
import {
  completeDaysIn,
  needsEncouragement,
  pastSacramentPeriod,
  SummaryDay,
} from './encouragement';

const TODAY = '2026-11-21';
const day = (back: number, over: Partial<SummaryDay> = {}): SummaryDay => ({
  day: addDays(TODAY, -back),
  marked: true,
  complete: true,
  closed: back > 0,
  ...over,
});
const week = (over: (back: number) => Partial<SummaryDay> = () => ({})) =>
  [0, 1, 2, 3, 4, 5, 6].map((b) => day(b, over(b)));
const state = (days: SummaryDay[], over = {}) => ({
  linked: true,
  days,
  treeThirsty: false,
  ...over,
});

describe('needsEncouragement', () => {
  it('a person keeping his rule does not need it', () => {
    expect(needsEncouragement(state(week()), TODAY)).toBe(false);
  });

  it('three quiet days in a row (today included) need it', () => {
    const quiet = week((b) => (b <= 2 ? { marked: false, complete: false } : {}));
    expect(needsEncouragement(state(quiet), TODAY)).toBe(true);
    const twoQuiet = week((b) => (b <= 1 ? { marked: false, complete: false } : {}));
    expect(needsEncouragement(state(twoQuiet), TODAY)).toBe(false);
  });

  it('marking without completing most closed days of the week needs it', () => {
    const half = week((b) => (b % 2 === 1 || b === 6 || b === 4 ? { complete: false } : {}));
    expect(needsEncouragement(state(half), TODAY)).toBe(true); // 1 of 6 closed complete
  });

  it('a thirsty tree needs it', () => {
    expect(needsEncouragement(state(week(), { treeThirsty: true }), TODAY)).toBe(true);
  });

  it('an unlinked person never does: nobody would read it', () => {
    expect(needsEncouragement(state([], { linked: false }), TODAY)).toBe(false);
  });

  it('counts complete days in the last 7 only', () => {
    expect(completeDaysIn([...week(), day(7), day(10)], TODAY)).toBe(7);
  });
});

describe('past 30 days without communion or confession (the servant digest)', () => {
  const last = (communion: number | null, confession: number | null) => ({
    communion: communion === null ? null : addDays(TODAY, -communion),
    confession: confession === null ? null : addDays(TODAY, -confession),
  });

  it('counts a communion or a confession more than 30 days old', () => {
    expect(pastSacramentPeriod(last(31, 2), TODAY)).toBe(true);
    expect(pastSacramentPeriod(last(2, 31), TODAY)).toBe(true);
    expect(pastSacramentPeriod(last(30, 30), TODAY)).toBe(false);
  });

  it('does not count a person with no date recorded', () => {
    expect(pastSacramentPeriod(last(null, null), TODAY)).toBe(false);
    expect(pastSacramentPeriod(last(null, 40), TODAY)).toBe(true);
  });
});
