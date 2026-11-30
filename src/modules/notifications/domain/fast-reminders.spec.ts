import { fastReminderOn } from './fast-reminders';

describe('the fasting reminder of a day', () => {
  it('the eve of a season fast comes first', () => {
    expect(fastReminderOn('2026-02-15')).toEqual({
      template: 'fast_eve',
      params: { fast: 'الصوم الكبير' },
      data: { fast: 'Lent' },
    });
    expect(fastReminderOn('2026-11-24')?.data).toEqual({ fast: 'Christmas' });
    // The Epiphany paramoun: 18 January 2027 is a Monday, kept; 18 January 2026 a Sunday, not.
    expect(fastReminderOn('2027-01-17')?.data).toEqual({ fast: 'Epiphany' });
    expect(fastReminderOn('2026-01-17')).toBeNull();
  });

  it('then the stations of the Great Fast, then Wednesday and Friday', () => {
    expect(fastReminderOn('2026-04-05')).toEqual({
      template: 'fast_station',
      params: { station: 'أحد الشعانين' },
      data: { station: 'palmSunday' },
    });
    expect(fastReminderOn('2026-04-09')?.data).toEqual({ station: 'covenantThursday' });
    expect(fastReminderOn('2026-04-10')).toEqual({
      template: 'fast_station',
      params: { station: 'الجمعة العظيمة' },
      data: { station: 'goodFriday' },
    });
    // The Sundays of the Great Fast of 2026: from 22 February to Palm Sunday.
    expect(
      ['2026-02-22', '2026-03-01', '2026-03-08', '2026-03-15', '2026-03-22', '2026-03-29'].map(
        (d) => fastReminderOn(d)?.params,
      ),
    ).toEqual([
      { station: 'أحد الكنوز' },
      { station: 'أحد التجربة' },
      { station: 'أحد الابن الضال' },
      { station: 'أحد السامرية' },
      { station: 'أحد المخلع' },
      { station: 'أحد المولود أعمى' },
    ]);
    expect(fastReminderOn('2026-04-12')?.data).toEqual({ station: 'easter' });
    expect(fastReminderOn('2026-10-02')?.template).toBe('fast_weekly');
    expect(fastReminderOn('2026-10-01')).toBeNull();
    expect(fastReminderOn('2026-03-04')).toBeNull(); // a Wednesday inside the Great Fast
    expect(fastReminderOn('2026-01-07')).toBeNull(); // the Nativity on a Wednesday
  });
});
