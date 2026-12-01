import { hashPin, isValidPin, lockSeconds, verifyPin } from './pin';

describe('PIN', () => {
  it('is 4 to 6 digits', () => {
    expect(['1234', '123456'].every(isValidPin)).toBe(true);
    expect(['123', '1234567', '12a4', '١٢٣٤'].some(isValidPin)).toBe(false);
  });

  it('is stored hashed with a salt, and verifies only the right PIN', () => {
    const stored = hashPin('2468');
    // Only the kind, a random salt and the hash: never the PIN. (A substring check on '2468'
    // failed whenever the random hex happened to hold those four characters.)
    expect(stored).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{64}$/);
    expect(hashPin('2468')).not.toBe(stored);
    expect(verifyPin('2468', stored)).toBe(true);
    expect(verifyPin('2469', stored)).toBe(false);
    expect(verifyPin('2468', 'garbage')).toBe(false);
  });

  it('locks for a growing delay after three wrong tries, up to a day', () => {
    expect([0, 1, 2].map(lockSeconds)).toEqual([0, 0, 0]);
    expect([3, 4, 5, 6].map(lockSeconds)).toEqual([60, 120, 240, 480]);
    expect(lockSeconds(30)).toBe(24 * 3600);
  });
});
