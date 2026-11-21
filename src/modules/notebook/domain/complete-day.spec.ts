import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isDayComplete, ItemRule } from './day';
import { defaultWeekdays, itemsForDay, Weekdays } from './rule';

/** The seeded primary program's items (assumed values, see docs/assumptions.md 24-25). */
const program: ItemRule[] = [
  { key: 'prayer_prime', type: 'check', target: 1, core: true },
  { key: 'prayer_terce', type: 'check', target: 1, core: false },
  { key: 'prayer_compline', type: 'check', target: 1, core: true },
  { key: 'bible', type: 'count', target: 2, core: true },
  { key: 'metanoia', type: 'count', target: 12, core: false },
  { key: 'fasting', type: 'check', target: 1, core: false },
];

const FRIDAY = '2026-11-27';
const MONDAY = '2026-11-23';
const SUNDAY = '2026-11-22';
const complete = (day: string, weekdays: Weekdays | null, marks: Record<string, number>) =>
  isDayComplete(itemsForDay(day, program, weekdays), marks);

describe('complete day (cases assumed from design section 8, not E3traf)', () => {
  const all = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

  it('is complete when every core item reaches its target, whatever the others', () => {
    expect(complete(MONDAY, null, all)).toBe(true);
    expect(complete(MONDAY, null, { ...all, metanoia: 0, fasting: 0 })).toBe(true);
  });

  it('is not complete when one core item is short, however much else is done', () => {
    expect(complete(MONDAY, null, { ...all, bible: 1, metanoia: 12, fasting: 1 })).toBe(false);
    expect(complete(MONDAY, null, { prayer_prime: 1, bible: 2 })).toBe(false);
    expect(complete(MONDAY, null, {})).toBe(false);
  });

  it('follows the weekday: a higher target on Friday, the default on Monday', () => {
    const weekdays = defaultWeekdays(program);
    weekdays[5] = weekdays[5]!.map((e) => (e.key === 'bible' ? { ...e, target: 4 } : e));
    expect(complete(FRIDAY, weekdays, all)).toBe(false);
    expect(complete(FRIDAY, weekdays, { ...all, bible: 4 })).toBe(true);
    expect(complete(MONDAY, weekdays, all)).toBe(true);
  });

  it('a core item left out of a weekday does not block that day', () => {
    const weekdays = defaultWeekdays(program);
    weekdays[0] = [
      { key: 'prayer_prime', target: 1 },
      { key: 'bible', target: 1 },
    ];
    expect(complete(SUNDAY, weekdays, { prayer_prime: 1, bible: 1 })).toBe(true);
  });

  it('a weekday with no core item is complete when all its items are done', () => {
    const weekdays = defaultWeekdays(program);
    weekdays[0] = [{ key: 'metanoia', target: 3 }];
    expect(complete(SUNDAY, weekdays, {})).toBe(false);
    expect(complete(SUNDAY, weekdays, { metanoia: 3 })).toBe(true);
  });

  it('a day with no item is never complete', () => {
    const weekdays = defaultWeekdays(program);
    weekdays[0] = [];
    expect(complete(SUNDAY, weekdays, all)).toBe(false);
  });
});

describe('one definition', () => {
  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return sources(full);
      return full.endsWith('.ts') && !full.endsWith('.spec.ts') ? [full] : [];
    });
  }

  it('no other code decides completeness', () => {
    const offenders = sources('src').filter((file) => {
      if (file.endsWith(join('notebook', 'domain', 'day.ts'))) return false;
      const text = readFileSync(file, 'utf8');
      // Filtering items on `core`, or a second isDayComplete, would be a second definition.
      return (
        /\.filter\(\s*\(?\w+\)?\s*=>\s*\w+\.core\b/.test(text) ||
        /function isDayComplete/.test(text)
      );
    });
    expect(offenders).toEqual([]);
  });
});
