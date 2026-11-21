import { lastDate, sacramentDateProblem, sundayRemindersDue } from './sacraments';

const today = '2026-11-21';

describe('sacrament dates', () => {
  it('accepts a communion from 90 days ago to today', () => {
    expect(sacramentDateProblem('communion', today, today)).toBeNull();
    expect(sacramentDateProblem('communion', '2026-08-23', today)).toBeNull(); // 90 days ago
    expect(sacramentDateProblem('communion', '2026-08-22', today)).toMatch(/within 90 days/);
  });

  it('accepts a confession today only', () => {
    expect(sacramentDateProblem('confession', today, today)).toBeNull();
    expect(sacramentDateProblem('confession', '2026-11-20', today)).toMatch(/on its day/);
  });

  it('refuses the future and malformed dates', () => {
    expect(sacramentDateProblem('communion', '2026-11-22', today)).toMatch(/future/);
    expect(sacramentDateProblem('communion', '2026-02-30', today)).toMatch(/real date/);
  });

  it('knows the last date of each kind from any source', () => {
    const dates = [
      { kind: 'communion' as const, date: '2026-11-01' },
      { kind: 'communion' as const, date: '2026-11-15' },
      { kind: 'confession' as const, date: '2026-10-30' },
    ];
    expect(lastDate(dates, 'communion')).toBe('2026-11-15');
    expect(lastDate(dates, 'confession')).toBe('2026-10-30');
    expect(lastDate([], 'confession')).toBeNull();
  });
});

describe('Sunday reminders', () => {
  const periods = { communion_days: 7, confession_days: 30 };
  const FIRST_SUNDAY = '2026-11-01';
  const SECOND_SUNDAY = '2026-11-08';
  const communion = (date: string) => ({ kind: 'communion' as const, date });
  const confession = (date: string) => ({ kind: 'confession' as const, date });

  it('reminds of communion with none in the last 7 days', () => {
    expect(sundayRemindersDue(SECOND_SUNDAY, [], periods)).toEqual(['communion']);
    expect(sundayRemindersDue(SECOND_SUNDAY, [communion('2026-11-01')], periods)).toEqual([
      'communion',
    ]); // 8 days ago
    expect(sundayRemindersDue(SECOND_SUNDAY, [communion('2026-11-02')], periods)).toEqual([]);
  });

  it('reminds of confession on the first Sunday only, with none in the last 30 days', () => {
    const recentCommunion = communion('2026-10-31');
    expect(sundayRemindersDue(FIRST_SUNDAY, [recentCommunion], periods)).toEqual(['confession']);
    expect(
      sundayRemindersDue(FIRST_SUNDAY, [recentCommunion, confession('2026-10-03')], periods),
    ).toEqual([]);
    expect(
      sundayRemindersDue(FIRST_SUNDAY, [recentCommunion, confession('2026-10-02')], periods),
    ).toEqual(['confession']);
    expect(sundayRemindersDue(SECOND_SUNDAY, [communion('2026-11-07')], periods)).toEqual([]);
  });

  it('takes its periods from the program', () => {
    expect(
      sundayRemindersDue(SECOND_SUNDAY, [communion('2026-10-30')], {
        communion_days: 14,
        confession_days: 30,
      }),
    ).toEqual([]);
  });
});
