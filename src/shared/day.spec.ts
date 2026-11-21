import { addDays, cairoHour, cairoToday, daysBetween, isDay } from './day';

describe('day', () => {
  it("is Cairo's calendar date, not UTC's", () => {
    // 22:30 UTC on 21 Nov is 00:30 on 22 Nov in Cairo (UTC+2 in winter).
    expect(cairoToday(new Date('2026-11-21T22:30:00Z'))).toBe('2026-11-22');
    expect(cairoToday(new Date('2026-11-21T21:59:00Z'))).toBe('2026-11-21');
    // Summer time (UTC+3): 21:30 UTC on 1 Jul is already 2 Jul in Cairo.
    expect(cairoToday(new Date('2026-07-01T21:30:00Z'))).toBe('2026-07-02');
  });

  it('accepts real dates only', () => {
    expect(isDay('2026-11-21')).toBe(true);
    expect(isDay('2028-02-29')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('2026-1-5')).toBe(false);
    expect(isDay('yesterday')).toBe(false);
  });

  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-11-20', '2026-11-22')).toBe(2);
  });
});

describe('cairoHour', () => {
  it('is the hour in Cairo, summer and winter', () => {
    expect(cairoHour(new Date('2026-11-21T18:10:00Z'))).toBe('20:00'); // UTC+2
    expect(cairoHour(new Date('2026-07-01T17:10:00Z'))).toBe('20:00'); // UTC+3
    expect(cairoHour(new Date('2026-11-21T22:30:00Z'))).toBe('00:00');
  });
});
