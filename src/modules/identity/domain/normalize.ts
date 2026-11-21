import { createHmac } from 'node:crypto';

/**
 * Normalization before matching (design section 7). The same functions run on what the
 * guardian types and on what Church Admin holds.
 */
const LETTERS: [RegExp, string][] = [
  [/[أإآٱ]/g, 'ا'], // alef forms
  [/ة/g, 'ه'], // taa marbuta
  [/[ىئیي]/g, 'ي'], // alef maqsura, yaa with hamza, Persian yaa
  [/ؤ/g, 'و'], // waw with hamza
  [/چ/g, 'ج'], // Persian che
  [/ڤ/g, 'ف'], // veh
  [/پ/g, 'ب'], // peh
  [/ک/g, 'ك'], // Persian kaf
  [/گ/g, 'ك'], // gaf
  [/ء/g, ''], // standalone hamza
  [/[ً-ٰٟ]/g, ''], // diacritics (tashkeel) and superscript alef
  [/ـ/g, ''], // tatweel
];

/** Diacritics (tashkeel), superscript alef and tatweel: decoration, not letters. */
const MARKS = /[ً-ٰٟـ]/g;
/** Arabic letters, including the Persian keyboard forms normalization maps, and spaces. */
const ARABIC_LETTERS = /^[ء-غف-يٱ-ۓ\s]+$/;

/** True when the text is an Arabic name: Arabic letters (with any diacritics) and spaces. */
export function isArabicName(raw: string): boolean {
  const letters = raw.replace(MARKS, '');
  return letters.trim().length > 0 && ARABIC_LETTERS.test(letters);
}

/** One spelling for every way of writing the same name. */
export function normalizeName(raw: string): string {
  let name = raw;
  for (const [from, to] of LETTERS) name = name.replace(from, to);
  const words = name.split(/\s+/).filter(Boolean);
  // Compound names: "عبد المسيح" and "عبدالمسيح" are one word.
  const joined: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (word === 'عبد' && i + 1 < words.length) {
      joined.push(word + words[i + 1]!);
      i += 1;
    } else {
      joined.push(word);
    }
  }
  return joined.join(' ');
}

/** The words of a name in order: the person, the father, the grandfather, then the rest. */
export function nameWords(raw: string): string[] {
  const normalized = normalizeName(raw);
  return normalized ? normalized.split(' ') : [];
}

const DIGITS: [RegExp, number][] = [
  [/[٠-٩]/g, 0x0660], // Arabic-Indic
  [/[۰-۹]/g, 0x06f0], // Persian
];

/**
 * An Egyptian mobile number in one format (+201XXXXXXXXX), from +20, 0020, 01 or 1 forms,
 * with Arabic or Persian digits, spaces and dashes. Null when it is not one.
 */
export function normalizePhone(raw: string): string | null {
  let digits = raw;
  for (const [range, zero] of DIGITS) {
    digits = digits.replace(range, (d) => String(d.charCodeAt(0) - zero));
  }
  digits = digits.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith('20')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^1[0125]\d{8}$/.test(digits) ? `+20${digits}` : null;
}

/** The stored form of a phone: an HMAC with a secret key. The number itself is never kept. */
export function phoneHmac(normalizedPhone: string, key: string): string {
  return createHmac('sha256', key).update(normalizedPhone).digest('hex');
}
