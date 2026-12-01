import { daysOf, fillDays, parseRange } from './range';

describe('the dashboard range (S-101)', () => {
  const today = '2026-12-01';

  it('defaults to the last 30 days up to today', () => {
    expect(parseRange(undefined, undefined, today)).toEqual({
      ok: true,
      from: '2026-11-02',
      to: '2026-12-01',
    });
  });

  it('takes both ends included, and one day', () => {
    expect(parseRange('2026-11-25', '2026-11-30', today)).toEqual({
      ok: true,
      from: '2026-11-25',
      to: '2026-11-30',
    });
    expect(parseRange(today, today, today)).toMatchObject({ ok: true, from: today, to: today });
  });

  it('refuses a date that does not exist, an end before the start, and more than 366 days', () => {
    expect(parseRange('2026-02-30', today, today)).toMatchObject({ ok: false, field: 'from' });
    expect(parseRange(undefined, '1-12-2026', today)).toMatchObject({ ok: false, field: 'to' });
    expect(parseRange('2026-12-02', today, today)).toMatchObject({ ok: false, field: 'to' });
    expect(parseRange('2025-11-30', today, today)).toMatchObject({ ok: false, field: 'from' });
    expect(parseRange('2025-12-01', today, today)).toMatchObject({ ok: true });
  });

  it('lists every day across a month end, oldest first', () => {
    expect(daysOf('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });

  it('fills each series per day with zero where a day has nothing', () => {
    const rows = fillDays('2026-11-30', '2026-12-01', {
      marks: new Map([['2026-12-01', 4]]),
      medals: new Map([['2026-11-30', 1]]),
    });
    expect(rows).toEqual([
      { day: '2026-11-30', marks: 0, medals: 1 },
      { day: '2026-12-01', marks: 4, medals: 0 },
    ]);
  });
});
