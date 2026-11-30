import { isFullName, isPastDay, tidyName } from './form-fields';

describe('the fields the join and edit forms share', () => {
  it('a birth date is a real day that has passed, from 1900', () => {
    expect(isPastDay('2015-03-14', '2026-11-30')).toBe(true);
    expect(isPastDay('2026-11-30', '2026-11-30')).toBe(true);
    expect(isPastDay('2030-01-01', '2026-11-30')).toBe(false);
    expect(isPastDay('1899-12-31', '2026-11-30')).toBe(false);
    expect(isPastDay('2015-02-30', '2026-11-30')).toBe(false);
    expect(isPastDay('14-03-2015', '2026-11-30')).toBe(false);
  });

  it('a full name is two to six words in Arabic letters', () => {
    expect(isFullName('أبانوب')).toBe(false);
    expect(isFullName('أبانوب مجدي')).toBe(true);
    expect(isFullName('  أبانوب   مجدي  فهيم ')).toBe(true);
    expect(isFullName('أ ب ت ث ج ح خ')).toBe(false);
    expect(isFullName('Abanoub Magdy')).toBe(false);
    expect(tidyName('  أبانوب   مجدي ')).toBe('أبانوب مجدي');
  });
});
