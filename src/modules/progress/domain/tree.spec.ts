import { addDays } from '../../../platform/time/day';
import {
  applyTreeChange,
  isThirsty,
  NO_TREE,
  onCompleteDay,
  onDayClosed,
  rebuildTree,
  stageFor,
  TreeConfig,
  TreeState,
} from './tree';

const config: TreeConfig = {
  stages: [
    { stage: 1, from_complete_days: 0 },
    { stage: 2, from_complete_days: 10 },
    { stage: 3, from_complete_days: 25 },
    { stage: 4, from_complete_days: 45 },
    { stage: 5, from_complete_days: 70 },
    { stage: 6, from_complete_days: 100 },
  ],
  fruit_after_streak: 7,
  branch_every_complete_days: 30,
  thirsty_after_missed_days: 1,
  dies_after_missed_days: 7,
};

const START = '2026-01-01';
const day = (n: number) => addDays(START, n);

/** n complete days in a row from START. */
function grown(n: number): TreeState {
  let s = { ...NO_TREE };
  for (let i = 0; i < n; i++) s = onCompleteDay(s, day(i), config);
  return s;
}

describe('the tree (cases assumed from design section 8, not E3traf)', () => {
  it('is planted by the first complete day, as a seed', () => {
    expect(grown(1)).toMatchObject({
      plantedOn: START,
      stage: 1,
      completeDays: 1,
      treesPlanted: 1,
    });
  });

  it('grows through its stages and reaches the last one at day 100', () => {
    expect(grown(9).stage).toBe(1);
    expect(grown(10).stage).toBe(2);
    expect(grown(99).stage).toBe(5);
    expect(grown(100).stage).toBe(6);
    expect(stageFor(250, config)).toBe(6);
  });

  it('gives a fruit after 7 complete days in a row, and another after 14', () => {
    expect(grown(6).fruits).toBe(0);
    expect(grown(7).fruits).toBe(1);
    expect(grown(14).fruits).toBe(2);
  });

  it('starts counting the row again after a gap', () => {
    let s = grown(6);
    s = onCompleteDay(s, day(7), config); // day 6 missed
    expect(s).toMatchObject({ run: 1, fruits: 0, completeDays: 7 });
  });

  it('grows a branch every 30 complete days, in a row or not', () => {
    expect(grown(29).branches).toBe(0);
    expect(grown(30).branches).toBe(1);
    expect(grown(60).branches).toBe(2);
  });

  it('is thirsty when yesterday was missed, not when only today is still open', () => {
    const s = grown(3); // complete up to day(2)
    expect(isThirsty(s, day(3), config)).toBe(false);
    expect(isThirsty(s, day(4), config)).toBe(true);
    expect(isThirsty(NO_TREE, day(4), config)).toBe(false);
  });

  it('dies after 7 closed days in a row without completion, and is planted again', () => {
    let s = grown(20);
    for (let i = 20; i < 26; i++) s = onDayClosed(s, day(i), false, config);
    expect(s).toMatchObject({ dead: false, missedInRow: 6 });
    s = onDayClosed(s, day(26), false, config);
    expect(s.dead).toBe(true);
    expect(isThirsty(s, day(27), config)).toBe(false);

    s = onCompleteDay(s, day(30), config);
    expect(s).toMatchObject({
      dead: false,
      plantedOn: day(30),
      stage: 1,
      completeDays: 1,
      fruits: 0,
      treesPlanted: 2,
    });
  });

  it('a complete closed day resets the missed count', () => {
    let s = grown(1);
    s = onDayClosed(s, day(1), false, config);
    s = onCompleteDay(s, day(2), config);
    s = onDayClosed(s, day(2), true, config);
    expect(s.missedInRow).toBe(0);
  });

  it('days before the first planting are not missed days', () => {
    expect(onDayClosed(NO_TREE, day(0), false, config)).toEqual(NO_TREE);
  });
});

describe('the fast path and the rebuild', () => {
  it('grows on a newer complete day and asks for a rebuild otherwise', () => {
    const s = grown(3);
    const change = (d: string, before: boolean, after: boolean) =>
      applyTreeChange(s, { day: d, completeBefore: before, completeAfter: after }, config);
    expect(change(day(3), false, true)).toMatchObject({ completeDays: 4 });
    expect(change(day(2), true, true)).toBe(s);
    expect(change(day(2), true, false)).toBe('rebuild');
    expect(change(day(1), false, true)).toBe('rebuild');
  });

  it('rebuilds the same tree from history, deaths included', () => {
    const facts = [
      ...Array.from({ length: 12 }, (_, i) => ({ day: day(i), complete: true })),
      ...Array.from({ length: 3 }, (_, i) => ({ day: day(12 + i), complete: false })),
      { day: day(25), complete: true },
    ];
    let s = { ...NO_TREE };
    for (let i = 0; i <= 25; i++) {
      const f = facts.find((x) => x.day === day(i));
      if (f?.complete) s = onCompleteDay(s, day(i), config);
      s = onDayClosed(s, day(i), Boolean(f?.complete), config);
    }
    expect(rebuildTree(facts, day(25), config)).toEqual(s);
    expect(s).toMatchObject({ treesPlanted: 2, plantedOn: day(25), completeDays: 1 });
  });

  it('matches a rebuild on every step of three months of marks', () => {
    let s = { ...NO_TREE };
    const facts: { day: string; complete: boolean }[] = [];
    for (let i = 0; i < 90; i++) {
      const isComplete = i % 11 !== 0 && i % 13 !== 1;
      facts.push({ day: day(i), complete: isComplete });
      const fast = applyTreeChange(
        s,
        { day: day(i), completeBefore: false, completeAfter: isComplete },
        config,
      );
      s = fast === 'rebuild' ? rebuildTree(facts, day(i - 1), config) : fast;
      s = onDayClosed(s, day(i), isComplete, config); // the nightly close of that day
      expect(s).toEqual(rebuildTree(facts, day(i), config));
    }
  });
});
