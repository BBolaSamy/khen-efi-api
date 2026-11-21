import {
  decideRefresh,
  hashRefreshToken,
  newRefreshToken,
  StoredRefreshToken,
} from './refresh-token';

const now = new Date('2026-11-21T10:00:00Z');
const valid: StoredRefreshToken = {
  usedAt: null,
  expiresAt: new Date('2026-12-01T00:00:00Z'),
  sessionRevokedAt: null,
  accountActive: true,
};

describe('refresh tokens', () => {
  it('are random and only their hash is comparable', () => {
    const a = newRefreshToken();
    expect(a).not.toBe(newRefreshToken());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashRefreshToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken(a)).toBe(hashRefreshToken(a));
  });

  it.each<[string, StoredRefreshToken | null, string]>([
    ['an unused, live token', valid, 'rotate'],
    ['an unknown token', null, 'unknown'],
    ['a token used before', { ...valid, usedAt: new Date('2026-11-20T00:00:00Z') }, 'reused'],
    ['an expired token', { ...valid, expiresAt: now }, 'expired'],
    ['a token of a revoked session', { ...valid, sessionRevokedAt: now }, 'revoked'],
    ['a token of a disabled account', { ...valid, accountActive: false }, 'revoked'],
  ])('decides %s', (_label, token, decision) => {
    expect(decideRefresh(token, now)).toBe(decision);
  });
});
