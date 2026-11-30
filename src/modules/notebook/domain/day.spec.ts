import {
  applyMark,
  capValue,
  dayItems,
  dayKind,
  earliestEditable,
  isDayComplete,
  isEditable,
  isMarked,
  ItemRule,
  openItems,
} from './day';

const rule: ItemRule[] = [
  { key: 'prayer_prime', type: 'check', target: 1, core: true },
  { key: 'bible', type: 'count', target: 2, core: true },
  { key: 'metanoia', type: 'count', target: 12, core: false },
];

describe('the day', () => {
  it('lists every item of the rule, unmarked ones at 0', () => {
    expect(dayItems(rule, { bible: 1 }).map((i) => [i.key, i.value])).toEqual([
      ['prayer_prime', 0],
      ['bible', 1],
      ['metanoia', 0],
    ]);
  });

  it('is complete when every core item reaches its target, whatever the others', () => {
    expect(isDayComplete(rule, {})).toBe(false);
    expect(isDayComplete(rule, { prayer_prime: 1, bible: 1 })).toBe(false);
    expect(isDayComplete(rule, { prayer_prime: 1, bible: 2 })).toBe(true);
    expect(isDayComplete(rule, { prayer_prime: 1, bible: 2, metanoia: 0 })).toBe(true);
  });

  it('ignores marks of items that are not in the rule', () => {
    expect(isDayComplete(rule, { prayer_prime: 1, bible: 2, old_item: 5 })).toBe(true);
    expect(dayItems(rule, { old_item: 5 })).toHaveLength(3);
  });

  it('knows past, today and future in Cairo days, and only today is editable', () => {
    expect(dayKind('2026-11-22', '2026-11-21')).toBe('future');
    expect(dayKind('2026-11-21', '2026-11-21')).toBe('today');
    expect(dayKind('2026-11-20', '2026-11-21')).toBe('past');
    expect(isEditable('2026-11-21', '2026-11-21')).toBe(true);
    expect(isEditable('2026-11-20', '2026-11-21')).toBe(false);
  });

  it('keeps a past day open for the grace window after it ends', () => {
    // 21 Nov 2026 at 10:00 Cairo (08:00 UTC), 24 hours of grace: yesterday is still open.
    const now = new Date('2026-11-21T08:00:00Z');
    const earliest = earliestEditable(now, 24);
    expect(earliest).toBe('2026-11-20');
    expect(isEditable('2026-11-20', '2026-11-21', earliest)).toBe(true);
    expect(isEditable('2026-11-19', '2026-11-21', earliest)).toBe(false);
    expect(isEditable('2026-11-22', '2026-11-21', earliest)).toBe(false);
    // No grace: only today. Six hours of grace at 10:00: yesterday has closed.
    expect(earliestEditable(now, 0)).toBe('2026-11-21');
    expect(earliestEditable(now, 6)).toBe('2026-11-21');
    // At 03:00 with six hours of grace, yesterday is still open.
    expect(earliestEditable(new Date('2026-11-21T01:00:00Z'), 6)).toBe('2026-11-20');
  });
});

describe('a mark', () => {
  it('caps a value above the target', () => {
    expect(capValue(rule[1]!, 7)).toBe(2);
    expect(capValue(rule[1]!, 1)).toBe(1);
    expect(capValue(rule[0]!, 3)).toBe(1);
  });

  it('sets one item, keeps the others and recalculates complete', () => {
    const first = applyMark(rule, { bible: 2 }, 'prayer_prime', 1);
    expect(first).toEqual({ marks: { bible: 2, prayer_prime: 1 }, complete: true, value: 1 });
    const undone = applyMark(rule, first!.marks, 'bible', 0);
    expect(undone).toEqual({ marks: { bible: 0, prayer_prime: 1 }, complete: false, value: 0 });
  });

  it('refuses an item that is not in the rule', () => {
    expect(applyMark(rule, {}, 'psalm', 1)).toBeNull();
  });

  it('reminds only of the items still below their target (design section 13)', () => {
    expect(openItems(rule, {}).map((i) => i.key)).toEqual(['prayer_prime', 'bible', 'metanoia']);
    expect(openItems(rule, { prayer_prime: 1, bible: 1 }).map((i) => i.key)).toEqual([
      'bible',
      'metanoia',
    ]);
    expect(openItems(rule, { prayer_prime: 1, bible: 2, metanoia: 12 })).toEqual([]);
  });
});

describe('a marked day', () => {
  it('has some item above 0; a mark taken back to 0 leaves it unmarked', () => {
    expect(isMarked({})).toBe(false);
    expect(isMarked({ prayer_prime: 1 })).toBe(true);
    expect(isMarked({ prayer_prime: 0, bible: 0 })).toBe(false);
    expect(isMarked({ prayer_prime: 0, bible: 2 })).toBe(true);
  });
});
