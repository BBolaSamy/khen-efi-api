import { churchDayItems } from './church-day';
import type { ItemRule } from './day';

const ITEMS: ItemRule[] = [
  { key: 'prayer_prime', type: 'check', target: 1, core: true },
  { key: 'metanoia', type: 'count', target: 12, core: false, calendar: 'metanoias' },
  { key: 'fasting', type: 'check', target: 1, core: false, calendar: 'fasts' },
];
const keys = (day: string) => churchDayItems(day, ITEMS).map((i) => i.key);

describe("the church's calendar on a day's items", () => {
  it('a weekday of a fast asks everything', () => {
    expect(keys('2026-11-30')).toEqual(['prayer_prime', 'metanoia', 'fasting']); // Nativity fast
  });

  it('no metanoias and no fast on a Saturday or Sunday, but the fast of Holy Saturday', () => {
    expect(keys('2026-11-28')).toEqual(['prayer_prime']);
    expect(keys('2026-04-11')).toEqual(['prayer_prime', 'fasting']); // Holy Saturday
  });

  it('the fast only on a day the church fasts', () => {
    expect(keys('2026-10-01')).toEqual(['prayer_prime', 'metanoia']); // an ordinary Thursday
    expect(keys('2026-10-02')).toEqual(['prayer_prime', 'metanoia', 'fasting']); // a Friday
    expect(keys('2026-04-15')).toEqual(['prayer_prime', 'metanoia']); // a Wednesday of the Fifty
  });
});
