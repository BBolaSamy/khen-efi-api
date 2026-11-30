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

  it('then Palm Sunday, Covenant Thursday and Easter, then Wednesday and Friday', () => {
    expect(fastReminderOn('2026-04-05')).toEqual({
      template: 'fast_station',
      params: { station: 'أحد الشعانين' },
      data: { station: 'palmSunday' },
    });
    expect(fastReminderOn('2026-04-09')?.data).toEqual({ station: 'covenantThursday' });
    expect(fastReminderOn('2026-04-12')?.data).toEqual({ station: 'easter' });
    expect(fastReminderOn('2026-10-02')?.template).toBe('fast_weekly');
    expect(fastReminderOn('2026-10-01')).toBeNull();
    expect(fastReminderOn('2026-03-04')).toBeNull(); // a Wednesday inside the Great Fast
    expect(fastReminderOn('2026-01-07')).toBeNull(); // the Nativity on a Wednesday
  });
});
