import {
  bigFastOn,
  bigFasts,
  bigFastStartingAfter,
  copticEaster,
  isWeeklyFast,
  lentStationOn,
} from './coptic';

describe('the Coptic fasts', () => {
  it('finds Easter by the Julian computus', () => {
    expect(copticEaster(2024)).toBe('2024-05-05');
    expect(copticEaster(2025)).toBe('2025-04-20');
    expect(copticEaster(2026)).toBe('2026-04-12');
    expect(copticEaster(2027)).toBe('2027-05-02');
    expect(copticEaster(2028)).toBe('2028-04-16');
  });

  it('places the big fasts of 2026', () => {
    expect(bigFasts(2026)).toEqual([
      { fast: 'jonah', from: '2026-02-02', to: '2026-02-04' },
      { fast: 'great_lent', from: '2026-02-16', to: '2026-04-11' },
      { fast: 'apostles', from: '2026-06-01', to: '2026-07-11' },
      { fast: 'virgin', from: '2026-08-07', to: '2026-08-21' },
      { fast: 'nativity', from: '2026-11-25', to: '2027-01-06' },
    ]);
  });

  it('knows the fast of a day, and the eve of each big fast', () => {
    expect(bigFastOn('2026-03-01')).toBe('great_lent');
    expect(bigFastOn('2027-01-03')).toBe('nativity');
    expect(bigFastOn('2026-04-12')).toBeNull();
    expect(bigFastStartingAfter('2026-02-15')).toBe('great_lent');
    expect(bigFastStartingAfter('2026-02-01')).toBe('jonah');
    expect(bigFastStartingAfter('2026-05-31')).toBe('apostles');
    expect(bigFastStartingAfter('2026-08-06')).toBe('virgin');
    expect(bigFastStartingAfter('2026-11-24')).toBe('nativity');
    expect(bigFastStartingAfter('2026-11-25')).toBeNull();
  });

  it('fasts Wednesday and Friday, except the fifty days, Christmas, Theophany and big fasts', () => {
    expect(isWeeklyFast('2026-10-02')).toBe(true); // a Friday
    expect(isWeeklyFast('2026-09-30')).toBe(true); // a Wednesday
    expect(isWeeklyFast('2026-10-01')).toBe(false); // a Thursday
    expect(isWeeklyFast('2026-04-15')).toBe(false); // the fifty days
    expect(isWeeklyFast('2026-05-29')).toBe(false); // still the fifty days
    expect(isWeeklyFast('2026-11-27')).toBe(false); // inside the nativity fast
    expect(isWeeklyFast('2026-01-07')).toBe(false); // Christmas on a Wednesday
    expect(isWeeklyFast('2026-01-09')).toBe(true);
  });

  it('names the stations of Great Lent', () => {
    expect(lentStationOn('2026-02-22')).toBe('kanuz');
    expect(lentStationOn('2026-04-05')).toBe('palm_sunday');
    expect(lentStationOn('2026-04-10')).toBe('good_friday');
    expect(lentStationOn('2026-04-12')).toBe('easter');
    expect(lentStationOn('2026-04-13')).toBeNull();
  });
});
