import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** The dashboard's users (S-106): their emails, passwords, invites and lockouts. */

export type SystemRole = 'owner' | 'admin';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
/** An invite from an owner lasts 7 days; the server command's, for the first owner, 24 hours. */
export const INVITE_DAYS = 7;
export const BOOTSTRAP_INVITE_HOURS = 24;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmail(email: string): boolean {
  return email.length <= 254 && EMAIL.test(email);
}

/** Any password of 8 to 200 characters: the owner asked for no other rule. */
export function isValidPassword(password: string): boolean {
  return password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
}

// scrypt N=2^15, r=8, p=1: about 32 MB and tens of milliseconds a check.
const N = 32768;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_MEMORY = 128 * N * R * 2;

function derive(password: string, salt: Buffer, n: number, r: number, p: number, length: number) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, length, { N: n, r, p, maxmem: MAX_MEMORY }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

/** Stored as "scrypt2:<N>:<r>:<p>:<salt hex>:<hash hex>", so the cost can grow later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, N, R, P, KEY_LENGTH);
  return ['scrypt2', N, R, P, salt.toString('hex'), hash.toString('hex')].join(':');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, saltHex, hashHex] = stored.split(':');
  if (kind !== 'scrypt2' || !n || !r || !p || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await derive(
    password,
    Buffer.from(saltHex, 'hex'),
    Number(n),
    Number(r),
    Number(p),
    expected.length,
  );
  return timingSafeEqual(actual, expected);
}

/**
 * A hash nobody's password matches, checked when the email is unknown, so an unknown email
 * takes as long to refuse as a wrong password.
 */
export const DECOY_HASH = `scrypt2:32768:8:1:${'0'.repeat(32)}:${'0'.repeat(128)}`;

/** An invite token: 32 random bytes, base64url. Only its SHA-256 is stored. */
export function newInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const FREE_SIGN_IN_TRIES = 4;
const FIRST_LOCK_SECONDS = 60;
const MAX_LOCK_SECONDS = 3600;

/**
 * How long an email locks after this many wrong passwords in a row: nothing for the first
 * four, then a minute at the fifth, doubling with each further one, up to an hour.
 */
export function signInLockSeconds(failures: number): number {
  if (failures <= FREE_SIGN_IN_TRIES) return 0;
  return Math.min(FIRST_LOCK_SECONDS * 2 ** (failures - FREE_SIGN_IN_TRIES - 1), MAX_LOCK_SECONDS);
}
