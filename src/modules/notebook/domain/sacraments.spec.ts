import { lastDate, sacramentDateProblem } from './sacraments';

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
