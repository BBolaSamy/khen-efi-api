import { claimCodeHash, newClaimCode, normalizeClaimCode } from './claim-code';

describe('claim codes', () => {
  it('are 8 unambiguous characters shown in two groups', () => {
    for (let i = 0; i < 50; i++)
      expect(newClaimCode()).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });

  it('accept what was typed with or without the dash, in any case', () => {
    expect(normalizeClaimCode('abcd-ef23')).toBe('ABCDEF23');
    expect(normalizeClaimCode(' ABCD EF23 ')).toBe('ABCDEF23');
    expect(normalizeClaimCode('ABCD-EF2')).toBeNull();
    expect(normalizeClaimCode('ABCD-EF20')).toBeNull(); // 0 is never used
  });

  it('are kept as an HMAC that depends on the secret', () => {
    expect(claimCodeHash('ABCDEF23', 'a')).not.toBe(claimCodeHash('ABCDEF23', 'b'));
    expect(claimCodeHash('ABCDEF23', 'a')).not.toContain('ABCDEF23');
  });
});
