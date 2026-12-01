import {
  DECOY_HASH,
  hashInviteToken,
  hashPassword,
  isEmail,
  isValidPassword,
  newInviteToken,
  normalizeEmail,
  signInLockSeconds,
  verifyPassword,
} from './system-admin';

describe('system admins (S-106)', () => {
  it('compares emails without case or spaces', () => {
    expect(normalizeEmail('  Owner@Example.TEST ')).toBe('owner@example.test');
    expect(isEmail('owner@example.test')).toBe(true);
    expect(isEmail('owner@example')).toBe(false);
    expect(isEmail('not an email')).toBe(false);
  });

  it('takes any password of 8 to 200 characters', () => {
    expect(isValidPassword('1234567')).toBe(false);
    expect(isValidPassword('12345678')).toBe(true);
    expect(isValidPassword('ب'.repeat(8))).toBe(true);
    expect(isValidPassword('x'.repeat(201))).toBe(false);
  });

  it('hashes with a salt and verifies only the same password', async () => {
    const a = await hashPassword('invented-pass-1');
    const b = await hashPassword('invented-pass-1');
    expect(a).toMatch(/^scrypt2:32768:8:1:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(a).not.toBe(b);
    await expect(verifyPassword('invented-pass-1', a)).resolves.toBe(true);
    await expect(verifyPassword('invented-pass-2', a)).resolves.toBe(false);
    await expect(verifyPassword('anything', DECOY_HASH)).resolves.toBe(false);
    await expect(verifyPassword('anything', 'scrypt:old:format')).resolves.toBe(false);
  });

  it('makes long random invite tokens and keeps only their hash', () => {
    const t = newInviteToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashInviteToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(t)).not.toBe(t);
    expect(newInviteToken()).not.toBe(t);
  });

  it('locks from the fifth wrong password: a minute, doubling, at most an hour', () => {
    expect([1, 2, 3, 4].map(signInLockSeconds)).toEqual([0, 0, 0, 0]);
    expect([5, 6, 7].map(signInLockSeconds)).toEqual([60, 120, 240]);
    expect(signInLockSeconds(30)).toBe(3600);
  });
});
