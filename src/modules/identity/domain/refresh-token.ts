import { createHash, randomBytes } from 'node:crypto';

export const REFRESH_TOKEN_TTL_DAYS = 30;

/** 256 random bits, URL-safe. Only its hash is stored. */
export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function refreshTokenExpiry(now: Date): Date {
  return new Date(now.getTime() + REFRESH_TOKEN_TTL_DAYS * 24 * 3600 * 1000);
}

export interface StoredRefreshToken {
  usedAt: Date | null;
  expiresAt: Date;
  sessionRevokedAt: Date | null;
  accountActive: boolean;
}

export type RefreshDecision = 'rotate' | 'unknown' | 'reused' | 'expired' | 'revoked';

/**
 * Whether a presented refresh token may be exchanged for a new pair. A token that was
 * already used means it leaked or was replayed: the whole session must be revoked.
 */
export function decideRefresh(token: StoredRefreshToken | null, now: Date): RefreshDecision {
  if (!token) return 'unknown';
  if (token.sessionRevokedAt || !token.accountActive) return 'revoked';
  if (token.usedAt) return 'reused';
  if (token.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'rotate';
}
