import { TREE_V5 } from '../../programs';
import { addDays, cairoDayStart } from '../../../platform/time/day';
import {
  applyTreeChange,
  NO_TREE,
  onCompleteDay,
  onDayClosed,
  rebuildTree,
  stageFor,
  thirstOf,
  TreeConfig,
  TreeState,
} from './tree';

/** The owner's rules of 27 November 2026 ("قواعد الشجرة الجديدة"). */
const config: TreeConfig = TREE_V5;

const START = '2026-01-01';
const day = (n: number) => addDays(START, n);
const HOUR = 3_600_000;

/** n complete days in a row from START, each closed at its midnight. */
function grown(n: number): TreeState {
  let s = { ...NO_TREE };
  for (let i = 0; i < n; i++) {
    s = onCompleteDay(s, day(i), config);
    s = onDayClosed(s, day(i), true, config);
  }
  return s;
}

/** After `grown`, `missed` days in a row closed without completion. */
function missing(state: TreeState, from: number, missed: number): TreeState {
  let s = state;
  for (let i = 0; i < missed; i++) s = onDayClosed(s, day(from + i), false, config);
  return s;
}

describe('the tree: thirty stages (owner, 27 November 2026)', () => {
  it('has no tree before the first complete day', () => {
    expect(NO_TREE).toMatchObject({ stage: 0, plantedOn: null });
  });

  it('plants a seed (stage 1) at once on the first complete day', () => {
    const s = onCompleteDay({ ...NO_TREE }, day(0), config);
    expect(s).toMatchObject({ plantedOn: day(0), stage: 1, completeDays: 1, stageDays: 0 });
    expect(s.treesPlanted).toBe(1);
  });

  it('grows only when the day closes at midnight, not at the mark', () => {
    let s = grown(1);
    expect(s).toMatchObject({ stage: 1, stageDays: 1 });
    s = onCompleteDay(s, day(1), config);
    expect(s).toMatchObject({ stage: 1, completeDays: 2, stageDays: 1 });
    s = onDayClosed(s, day(1), true, config);
    expect(s).toMatchObject({ stage: 2, stageDays: 2 });
  });

  it.each([
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 3],
    [5, 4],
    [9, 5],
    [10, 6],
    [25, 9],
    [49, 11],
    [50, 12],
    [102, 16],
    [208, 21],
    [729, 29],
    [730, 30],
    [1000, 30],
  ])('after %i complete days it is on stage %i', (days, stage) => {
    expect(stageFor(days, config)).toBe(stage);
  });

  it('keeps no fruit and no branch count (fruit is a stage now)', () => {
    expect(grown(40)).toMatchObject({ fruits: 0, branches: 0, stage: 11 });
  });
});

describe('the thirst: fifteen levels by the hour', () => {
  /** A tree after `stageDays` complete days, then one missed day closed. */
  function thirstyAt(stageDays: number, hoursAfter: number) {
    const s = missing(grown(stageDays), stageDays, 1);
    const since = cairoDayStart(day(stageDays + 1));
    const now = new Date(since.getTime() + hoursAfter * HOUR);
    return thirstOf(s, day(stageDays), now, config);
  }

  it('is watered while no missed day has closed', () => {
    expect(thirstOf(grown(3), day(2), new Date(), config)).toEqual({
      level: 1,
      state: 'watered',
      hours: 0,
      since: null,
      diesAt: null,
    });
  });

  it('has no thirst before a tree is planted', () => {
    expect(thirstOf({ ...NO_TREE }, null, new Date(), config)).toMatchObject({
      level: 0,
      state: 'none',
    });
  });

  it('starts at the midnight that closed the missed day, and reports whole hours', () => {
    const t = thirstyAt(1, 5.5);
    expect(t.since).toEqual(cairoDayStart(day(2)));
    expect(t.hours).toBe(5);
    expect(t.diesAt).toEqual(new Date(cairoDayStart(day(2)).getTime() + 7 * 24 * HOUR));
  });

  // level = floor(hours / (days it lasts x 24) x 14) + 1, for each length in the table.
  it.each([
    [1, 7],
    [10, 6],
    [25, 5],
    [50, 4],
  ])(
    'a tree after %i complete days (lasts %i days) climbs a level each 14th of its time',
    (stageDays, lasts) => {
      const step = (lasts * 24) / 14;
      for (let level = 2; level <= 14; level++) {
        const boundary = (level - 1) * step;
        expect(thirstyAt(stageDays, boundary - 1 / 60).level).toBe(level - 1);
        expect(thirstyAt(stageDays, boundary + 1 / 60).level).toBe(level);
      }
    },
  );

  it("matches the owner's table, which shows the hours rounded down", () => {
    // 7 days: level 2 at 12h; 6 days: level 2 at "10h"; 5 days: level 5 at "1d 10h";
    // 4 days: level 12 at "3d 3h".
    expect(thirstyAt(1, 12).level).toBe(2);
    expect(thirstyAt(10, 10.3).level).toBe(2);
    expect(thirstyAt(25, 34.3).level).toBe(5);
    expect(thirstyAt(50, 75.5).level).toBe(12);
  });

  it('names the state by time: thirsty, then wilting, then its last day, then dead', () => {
    // A 4-day tree (stage 12): 96 hours in all.
    expect(thirstyAt(50, 0)).toMatchObject({ state: 'thirsty', level: 1 });
    expect(thirstyAt(50, 23.9).state).toBe('thirsty');
    expect(thirstyAt(50, 24).state).toBe('wilting');
    expect(thirstyAt(50, 71.9).state).toBe('wilting');
    expect(thirstyAt(50, 72).state).toBe('last_day');
    expect(thirstyAt(50, 95.9)).toMatchObject({ state: 'last_day', level: 14 });
    expect(thirstyAt(50, 96)).toMatchObject({ state: 'dead', level: 15 });
  });

  describe('when Egypt changes the clock, the thirst still keeps to midnights', () => {
    /** A seed (7 days) whose last complete day is `last`, closed through `closedThrough`. */
    const seed = (last: string, missedInRow: number): TreeState => ({
      ...NO_TREE,
      plantedOn: last,
      stage: 1,
      completeDays: 1,
      stageDays: 1,
      run: 1,
      lastCompleteDay: last,
      missedInRow,
      treesPlanted: 1,
    });

    it('a 25-hour day in October: its last day lasts until the midnight that ends it', () => {
      // Missed 25 October 2027; 28 October has 25 hours (summer time ends).
      const s = seed('2027-10-24', 7);
      const at = (iso: string) => thirstOf(s, '2027-10-31', new Date(iso), config);
      expect(at('2027-10-31T21:30:00Z').state).toBe('wilting'); // 23:30 on 31 October
      expect(at('2027-10-31T22:00:00Z').state).toBe('last_day'); // 00:00 on 1 November
      expect(at('2027-11-01T21:30:00Z')).toMatchObject({
        state: 'last_day', // 23:30 on 1 November
        level: 14,
        since: cairoDayStart('2027-10-26'),
        diesAt: cairoDayStart('2027-11-02'),
      });
      expect(at('2027-11-01T22:00:00Z')).toMatchObject({ state: 'dead', level: 15 });
    });

    it('a 23-hour day in April: it dies at the midnight, not an hour into the next day', () => {
      // Missed 26 April 2027; 30 April has 23 hours (summer time starts).
      const s = seed('2027-04-25', 7);
      const at = (iso: string) => thirstOf(s, '2027-05-02', new Date(iso), config);
      expect(at('2027-05-02T21:00:00Z').state).toBe('last_day'); // 00:00 on 3 May
      expect(at('2027-05-03T20:59:00Z').state).toBe('last_day');
      expect(at('2027-05-03T21:00:00Z')).toMatchObject({
        state: 'dead', // 00:00 on 4 May
        diesAt: cairoDayStart('2027-05-04'),
      });
    });
  });

  it('is watered again the moment a day is complete, whatever the level', () => {
    let s = missing(grown(3), 3, 4);
    s = onCompleteDay(s, day(7), config);
    expect(s.missedInRow).toBe(0);
    expect(thirstOf(s, day(6), new Date(), config).state).toBe('watered');
  });
});

describe('death and a new seed', () => {
  it('dies at the close that ends its days without water (7-day stage: the 8th missed day)', () => {
    const before = missing(grown(1), 1, 7);
    expect(before.dead).toBe(false);
    expect(thirstOf(before, day(7), cairoDayStart(day(8)), config).state).toBe('last_day');
    const after = onDayClosed(before, day(8), false, config);
    expect(after.dead).toBe(true);
    expect(thirstOf(after, day(8), new Date(), config)).toMatchObject({
      state: 'dead',
      level: 15,
    });
  });

  it('lasts as long as its stage says: a 4-day stage dies at the 5th missed day', () => {
    expect(missing(grown(50), 50, 4).dead).toBe(false);
    expect(missing(grown(50), 50, 5).dead).toBe(true);
  });

  it('plants a new seed on stage 1 with the next complete day', () => {
    const dead = missing(grown(10), 10, 7);
    expect(dead).toMatchObject({ dead: true, stage: 6 });
    expect(onCompleteDay(dead, day(20), config)).toMatchObject({
      dead: false,
      stage: 1,
      completeDays: 1,
      stageDays: 0,
      plantedOn: day(20),
      treesPlanted: 2,
    });
  });
});

describe('rebuild and the fast path', () => {
  it('rebuilds to exactly what the day-by-day rules gave', () => {
    const pattern = [1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 1];
    const facts = pattern.map((c, i) => ({ day: day(i), complete: c === 1 }));
    let s = { ...NO_TREE };
    for (const f of facts) {
      if (f.complete) s = onCompleteDay(s, f.day, config);
      s = onDayClosed(s, f.day, f.complete, config);
    }
    expect(rebuildTree(facts, day(pattern.length - 1), config)).toEqual(s);
  });

  it('takes a newly complete newest day on the fast path; anything else needs a rebuild', () => {
    const s = grown(3);
    const change = (d: number, before: boolean, after: boolean) =>
      applyTreeChange(s, { day: day(d), completeBefore: before, completeAfter: after }, config);
    expect(change(3, false, true)).toEqual(onCompleteDay(s, day(3), config));
    expect(change(2, true, false)).toBe('rebuild');
    expect(change(1, false, true)).toBe('rebuild');
  });
});
