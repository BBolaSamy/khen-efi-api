import { isArabicName, nameWords, normalizeName, normalizePhone, phoneHmac } from './normalize';

describe('name normalization (every row of the table in design section 7)', () => {
  it.each([
    ['أ إ آ become ا', 'أنطون', 'انطون'],
    ['إ', 'إيليا', 'ايليا'],
    ['آ', 'آمال', 'امال'],
    ['ة becomes ه', 'سارة', 'ساره'],
    ['ى becomes ي', 'مجدى', 'مجدي'],
    ['ئ becomes ي', 'هانئ', 'هاني'],
    ['ؤ becomes و', 'فؤاد', 'فواد'],
    ['standalone hamza is removed', 'بهاء', 'بها'],
    ['diacritics are removed', 'مَرْيَم', 'مريم'],
    ['tatweel is removed', 'مـــينا', 'مينا'],
    ['چ becomes ج', 'چورچ', 'جورج'],
    ['ڤ becomes ف', 'ڤيكتور', 'فيكتور'],
    ['پ becomes ب', 'پولا', 'بولا'],
    ['Persian ی becomes ي', 'بیشوی', 'بيشوي'],
    ['Persian ک becomes ك', 'کيرلس', 'كيرلس'],
    ['extra spaces collapse', '  مينا   عادل  ', 'مينا عادل'],
    ['a compound name is one word', 'عبد المسيح', 'عبدالمسيح'],
  ])('%s', (_rule, typed, normalized) => {
    expect(normalizeName(typed)).toBe(normalized);
  });

  it('writes a compound name the same with or without the space', () => {
    expect(normalizeName('عبد المسيح نبيل')).toBe(normalizeName('عبدالمسيح نبيل'));
  });

  it('splits a name into its words in order', () => {
    expect(nameWords('مينا  عادل عبد المسيح')).toEqual(['مينا', 'عادل', 'عبدالمسيح']);
    expect(nameWords('   ')).toEqual([]);
  });
});

describe('Arabic names only', () => {
  it('accepts Arabic letters, diacritics and spaces', () => {
    expect(isArabicName('مينا عادل')).toBe(true);
    expect(isArabicName('مَرْيَم چورچ')).toBe(true);
  });

  it('refuses Latin letters, digits and symbols', () => {
    expect(isArabicName('Mina عادل')).toBe(false);
    expect(isArabicName('مينا 2')).toBe(false);
    expect(isArabicName('مينا ٢')).toBe(false);
    expect(isArabicName('مينا!')).toBe(false);
    expect(isArabicName('   ')).toBe(false);
  });
});

describe('phone normalization', () => {
  it.each([
    ['+20 form', '+201001234567'],
    ['0020 form', '00201001234567'],
    ['01 form', '01001234567'],
    ['without the leading zero', '1001234567'],
    ['Arabic digits', '٠١٠٠١٢٣٤٥٦٧'],
    ['Persian digits', '۰۱۰۰۱۲۳۴۵۶۷'],
    ['spaces and dashes', '010 0123-4567'],
  ])('reads the %s', (_form, typed) => {
    expect(normalizePhone(typed)).toBe('+201001234567');
  });

  it('accepts every Egyptian mobile prefix and refuses anything else', () => {
    expect(normalizePhone('01112345678')).toBe('+201112345678');
    expect(normalizePhone('01212345678')).toBe('+201212345678');
    expect(normalizePhone('01512345678')).toBe('+201512345678');
    expect(normalizePhone('01312345678')).toBeNull();
    expect(normalizePhone('0223456789')).toBeNull(); // a landline
    expect(normalizePhone('0100123456')).toBeNull(); // too short
    expect(normalizePhone('phone')).toBeNull();
  });
});

describe('phone HMAC', () => {
  const key = 'test-phone-key-0123456789abcdef0123';

  it('is the same for every form of one number, and never contains the number', () => {
    const a = phoneHmac(normalizePhone('+201001234567')!, key);
    const b = phoneHmac(normalizePhone('٠١٠٠١٢٣٤٥٦٧')!, key);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain('1001234567');
  });

  it('depends on the secret key', () => {
    expect(phoneHmac('+201001234567', key)).not.toBe(phoneHmac('+201001234567', `${key}x`));
  });
});
