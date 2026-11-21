import {
  applyDayChange,
  countsForStreak,
  DayFact,
  displayedStreak,
  EMPTY_STREAK,
  isMilestone,
  reachedMilestone,
  rebuildStreak,
  StreakState,
} from './streak';

const counted = (day: string, complete = false): DayFact => ({ day, counted: true, complete });
const blank = (day: string): DayFact => ({ day, counted: false, complete: false });
const change = (day: string, before: boolean, after: boolean, completeAfter = false) => ({
  day,
  before: { counted: before, complete: false },
  after: { counted: after, complete: completeAfter },
});

describe('which days count', () => {
  const items = ['prayer_prime', 'prayer_compline', 'bible'];
  it('counts a day with at least one counted item marked', () => {
    expect(countsForStreak(items, { bible: 1 })).toBe(true);
    expect(countsForStreak(items, { metanoia: 12 })).toBe(false);
    expect(countsForStreak(items, { bible: 0 })).toBe(false);
  });
});

describe('the streak from history', () => {
  it('is 1 on the first day', () => {
    expect(rebuildStreak([counted('2026-11-21')])).toMatchObject({ current: 1, longest: 1 });
  });

  it('grows with consecutive days', () => {
    const s = rebuildStreak([counted('2026-11-19'), counted('2026-11-20'), counted('2026-11-21')]);
    expect(s).toEqual({ current: 3, longest: 3, lastCountedDay: '2026-11-21', completeDays: 0 });
  });

  it('starts again after a missed day and keeps the longest', () => {
    const s = rebuildStreak([
      counted('2026-11-15'),
      counted('2026-11-16'),
      counted('2026-11-17'),
      blank('2026-11-18'),
      counted('2026-11-19'),
    ]);
    expect(s).toMatchObject({ current: 1, longest: 3, lastCountedDay: '2026-11-19' });
  });

  it('counts complete days whether or not they count for the streak', () => {
    const s = rebuildStreak([
      counted('2026-11-20', true),
      { day: '2026-11-21', counted: false, complete: true },
    ]);
    expect(s.completeDays).toBe(2);
  });

  it('does not depend on the order of the facts', () => {
    const days = [counted('2026-11-21'), counted('2026-11-19'), counted('2026-11-20')];
    expect(rebuildStreak(days)).toEqual(rebuildStreak([...days].reverse()));
  });
});

describe('the fast path', () => {
  const after3: StreakState = rebuildStreak([
    counted('2026-11-19'),
    counted('2026-11-20'),
    counted('2026-11-21'),
  ]);

  it('adds the next day', () => {
    expect(applyDayChange(after3, change('2026-11-22', false, true))).toMatchObject({
      current: 4,
      longest: 4,
      lastCountedDay: '2026-11-22',
    });
  });

  it('starts again after a gap', () => {
    expect(applyDayChange(after3, change('2026-11-24', false, true))).toMatchObject({
      current: 1,
      longest: 3,
    });
  });

  it('changes nothing when a counted day stays counted, except complete days', () => {
    const same = applyDayChange(after3, change('2026-11-21', true, true, true));
    expect(same).toEqual({ ...after3, completeDays: 1 });
  });

  it('asks for a rebuild for a late mark on an earlier day, or an unmarked day', () => {
    expect(applyDayChange(after3, change('2026-11-17', false, true))).toBe('rebuild');
    expect(applyDayChange(after3, change('2026-11-21', true, false))).toBe('rebuild');
  });

  it('marking yesterday within the window joins today into one streak after a rebuild', () => {
    const today = rebuildStreak([counted('2026-11-21')]);
    expect(applyDayChange(today, change('2026-11-20', false, true))).toBe('rebuild');
    expect(rebuildStreak([counted('2026-11-20'), counted('2026-11-21')])).toMatchObject({
      current: 2,
    });
  });

  it('matches a rebuild on every step of a month of marks', () => {
    let state = { ...EMPTY_STREAK };
    const facts: DayFact[] = [];
    for (let d = 1; d <= 30; d++) {
      const day = `2026-11-${String(d).padStart(2, '0')}`;
      const isCounted = d % 7 !== 0;
      const next = applyDayChange(state, change(day, false, isCounted, d % 3 === 0));
      facts.push({ day, counted: isCounted, complete: d % 3 === 0 });
      state = next === 'rebuild' ? rebuildStreak(facts) : next;
      expect(state).toEqual(rebuildStreak(facts));
    }
  });
});

describe('the displayed streak', () => {
  const s = rebuildStreak([counted('2026-11-19'), counted('2026-11-20')]);
  it('is alive today and the day after the last counted day, and 0 after a missed day', () => {
    expect(displayedStreak(s, '2026-11-20')).toBe(2);
    expect(displayedStreak(s, '2026-11-21')).toBe(2);
    expect(displayedStreak(s, '2026-11-22')).toBe(0);
    expect(displayedStreak(EMPTY_STREAK, '2026-11-22')).toBe(0);
  });
});

describe('milestones from the program version', () => {
  const m = { first: [5, 15, 25], every: 10 };
  it('are the first ones, then every N days after the last', () => {
    expect([5, 15, 25, 35, 45].every((n) => isMilestone(n, m))).toBe(true);
    expect([1, 4, 10, 20, 30, 36].some((n) => isMilestone(n, m))).toBe(false);
  });

  it('are reached only when the streak grows onto one', () => {
    expect(reachedMilestone(4, 5, m)).toBe(5);
    expect(reachedMilestone(5, 5, m)).toBeNull();
    expect(reachedMilestone(5, 6, m)).toBeNull();
    expect(reachedMilestone(34, 35, { first: [5], every: 10 })).toBe(35);
  });
});
