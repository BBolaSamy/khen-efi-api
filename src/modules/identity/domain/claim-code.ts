import { createHmac, randomInt } from 'node:crypto';

/** No 0/O, 1/I/L: a code is read off one screen and typed on another. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CLAIM_CODE_LENGTH = 8;
export const CLAIM_CODE_MINUTES = 10;

/** A new code, shown as "ABCD-EF23". */
export function newClaimCode(): string {
  let raw = '';
  for (let i = 0; i < CLAIM_CODE_LENGTH; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** What the user typed, in the one form that is hashed: no dash or spaces, upper case. */
export function normalizeClaimCode(typed: string): string | null {
  const raw = typed.replace(/[\s-]/g, '').toUpperCase();
  if (raw.length !== CLAIM_CODE_LENGTH) return null;
  return [...raw].every((ch) => ALPHABET.includes(ch)) ? raw : null;
}

/** Only this HMAC is stored. */
export function claimCodeHash(normalized: string, secret: string): string {
  return createHmac('sha256', `${secret}:claim-code`).update(normalized).digest('hex');
}
