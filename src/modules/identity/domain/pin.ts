import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** A PIN is 4 to 6 digits (design section 7: "an optional PIN per profile"). */
export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

const PREFIX = 'scrypt';
const SEPARATOR = ':';

/** scrypt with a random salt, stored as "scrypt:<salt hex>:<hash hex>". */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32);
  return [PREFIX, salt.toString('hex'), hash.toString('hex')].join(SEPARATOR);
}

export function verifyPin(pin: string, stored: string): boolean {
  const [kind, saltHex, hashHex] = stored.split(SEPARATOR);
  if (kind !== PREFIX || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

export const FREE_TRIES = 3;
const FIRST_LOCK_SECONDS = 60;
const MAX_LOCK_SECONDS = 24 * 3600;

/**
 * How long the profile locks after this many wrong PINs in a row: nothing for the first
 * tries, then one minute, doubling with each further wrong PIN, up to a day.
 */
export function lockSeconds(failures: number): number {
  if (failures < FREE_TRIES) return 0;
  return Math.min(FIRST_LOCK_SECONDS * 2 ** (failures - FREE_TRIES), MAX_LOCK_SECONDS);
}

/** How long one unlock lasts for the session that made it. */
export const UNLOCK_MINUTES = 30;
