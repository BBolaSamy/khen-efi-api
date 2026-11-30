import fixture from './fixtures/e3traf-dates-2026-2027.json';
import { nayrouzOn } from './day';
import {
  abstinenceApplies,
  copticEaster,
  fastOn,
  fastStartingAfter,
  fastsOf,
  feastOn,
  keptDaysOf,
  keptFastOn,
  metanoiasApply,
  occasionOn,
  theophanyOn,
  toCoptic,
} from './coptic';

interface FixtureYear {
  easter: string;
  theophany: string;
  feasts: { feast: string; date: string }[];
  fasts: { key: string; name: string; from: string; to: string; days: number; keptDays: number }[];
  days: { date: string; abstinence: boolean; fast: string | null; occasion: string | null }[];
}
const years = fixture as unknown as Record<string, FixtureYear>;

/**
 * E3traf's own results (app and server agreed on every day of 2026 and 2027, commit 8209f87):
 * the Core must give the same on every day.
 */
describe.each(Object.entries(years))('the calendar of %s, day by day, as E3traf', (year, y) => {
  it('Easter and the Theophany', () => {
    expect(copticEaster(Number(year))).toBe(y.easter);
    expect(theophanyOn(Number(year))).toBe(y.theophany);
  });

  it('every feast, on its day and no other', () => {
    const ours = y.days.flatMap((d) => {
      const f = feastOn(d.date);
      return f ? [{ feast: f, date: d.date }] : [];
    });
    expect(ours).toEqual(y.feasts.map((f) => ({ feast: f.feast, date: f.date })));
  });

  it('every season fast, its days and its kept days', () => {
    expect(
      fastsOf(Number(year)).map((f) => ({
        key: f.key,
        name: f.name,
        from: f.from,
        to: f.to,
        keptDays: keptDaysOf(f).length,
      })),
    ).toEqual(
      y.fasts.map((f) => ({
        key: f.key,
        name: f.name,
        from: f.from,
        to: f.to,
        keptDays: f.keptDays,
      })),
    );
  });

  it('the fast, the abstinence and the occasion of every day', () => {
    const differ = y.days.filter(
      (d) =>
        fastOn(d.date) !== d.fast ||
        abstinenceApplies(d.date) !== d.abstinence ||
        occasionOn(d.date) !== d.occasion,
    );
    expect(differ).toEqual([]);
  });
});

describe('the rest of E3traf’s rules', () => {
  it('reads Coptic dates by the Julian Day Number', () => {
    expect(toCoptic('2026-01-07')).toEqual({ year: 1742, month: 4, day: 29 });
    expect(toCoptic('2026-09-11')).toEqual({ year: 1743, month: 1, day: 1 });
    expect(toCoptic('2027-09-12')).toEqual({ year: 1744, month: 1, day: 1 });
    expect(toCoptic('2027-09-11')).toEqual({ year: 1743, month: 13, day: 6 });
  });

  it('the Nayrouz the school year uses is 1 Tout, every year of 1900-2099', () => {
    for (let year = 1900; year <= 2099; year++) {
      expect(toCoptic(nayrouzOn(year))).toMatchObject({ month: 1, day: 1 });
    }
  });

  it('moves the Theophany after a Coptic leap year', () => {
    expect(['2024', '2025', '2026', '2027', '2028'].map((y) => theophanyOn(Number(y)))).toEqual([
      '2024-01-20',
      '2025-01-19',
      '2026-01-19',
      '2027-01-19',
      '2028-01-20',
    ]);
  });

  it('no metanoias on Saturday or Sunday (shared case table)', () => {
    const cases: [string, boolean][] = [
      ['2026-11-27', true],
      ['2026-11-28', false],
      ['2026-11-29', false],
      ['2026-04-24', true],
      ['2026-04-25', false],
      ['2024-02-29', true],
      ['2023-01-01', false],
      ['2027-01-02', false],
    ];
    for (const [day, applies] of cases) expect(metanoiasApply(day)).toBe(applies);
  });

  it('no abstinence on Saturday or Sunday but Holy Saturday (shared case table)', () => {
    const cases: [string, boolean][] = [
      ['2026-11-28', false],
      ['2026-03-07', false],
      ['2026-04-04', false],
      ['2026-04-05', false],
      ['2026-04-10', true],
      ['2026-04-11', true],
      ['2026-04-12', false],
      ['2027-05-01', true],
      ['2027-04-24', false],
      ['2026-08-08', false],
    ];
    for (const [day, applies] of cases) expect(abstinenceApplies(day)).toBe(applies);
  });

  it('a fast kept whole: kept days of seasons, then Wednesday and Friday', () => {
    expect(keptFastOn('2026-11-30')).toMatchObject({ name: 'صوم الميلاد' });
    expect(keptFastOn('2026-11-28')).toBeNull(); // a Saturday in the Nativity fast
    expect(keptFastOn('2026-04-11')).toMatchObject({ name: 'الصوم الكبير' }); // Holy Saturday
    expect(keptFastOn('2026-10-02')).toEqual({ name: 'صوم الجمعة', season: null });
    expect(keptFastOn('2026-04-15')).toBeNull(); // a Wednesday of the Fifty days
    expect(keptFastOn('2026-01-18')).toBeNull(); // the paramoun on a Sunday is not kept
    expect(fastStartingAfter('2027-01-17')?.key).toBe('Epiphany');
  });
});
