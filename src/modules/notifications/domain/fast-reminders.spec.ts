import { fastReminderOn } from './fast-reminders';

describe('the fasting reminder of a day', () => {
  it('the eve of a big fast comes first', () => {
    expect(fastReminderOn('2026-02-15')).toEqual({
      template: 'fast_eve',
      params: { fast: 'الصوم الكبير' },
      data: { fast: 'great_lent' },
    });
    // 6 August 2026 is a Thursday; 24 November 2026 a Tuesday.
    expect(fastReminderOn('2026-11-24')?.data).toEqual({ fast: 'nativity' });
  });

  it('then a station of Great Lent, then Wednesday and Friday', () => {
    expect(fastReminderOn('2026-04-05')).toEqual({
      template: 'fast_station',
      params: { station: 'أحد الشعانين' },
      data: { station: 'palm_sunday' },
    });
    expect(fastReminderOn('2026-10-02')?.template).toBe('fast_weekly');
    expect(fastReminderOn('2026-10-01')).toBeNull();
    expect(fastReminderOn('2026-03-04')).toBeNull(); // a Wednesday inside Great Lent
  });
});
