import { applyMark, capValue, dayItems, dayKind, isDayComplete, isEditable, ItemRule } from './day';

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
});
