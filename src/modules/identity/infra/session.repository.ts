import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface RefreshTokenWithSession {
  id: string;
  sessionId: string;
  usedAt: Date | null;
  expiresAt: Date;
  session: {
    accountId: string;
    clientAppKey: string;
    revokedAt: Date | null;
    accountActive: boolean;
  };
}

/** session and refresh_token. */
@Injectable()
export class SessionRepository {
  constructor(private readonly db: Db) {}

  async createSession(accountId: string, clientAppKey: string): Promise<string> {
    const row = await this.db.client.session.create({ data: { accountId, clientAppKey } });
    return row.id;
  }

  async addRefreshToken(sessionId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.db.client.refreshToken.create({ data: { sessionId, tokenHash, expiresAt } });
  }

  async findRefreshToken(tokenHash: string): Promise<RefreshTokenWithSession | null> {
    const row = await this.db.client.refreshToken.findUnique({
      where: { tokenHash },
      include: { session: { include: { account: { select: { state: true } } } } },
    });
    if (!row) return null;
    return {
      id: row.id,
      sessionId: row.sessionId,
      usedAt: row.usedAt,
      expiresAt: row.expiresAt,
      session: {
        accountId: row.session.accountId,
        clientAppKey: row.session.clientAppKey,
        revokedAt: row.session.revokedAt,
        accountActive: row.session.account.state === 'active',
      },
    };
  }

  /** Marks the token used. False when another request used it first. */
  async consume(tokenId: string, now: Date): Promise<boolean> {
    const { count } = await this.db.client.refreshToken.updateMany({
      where: { id: tokenId, usedAt: null },
      data: { usedAt: now },
    });
    return count === 1;
  }

  async touchSession(sessionId: string, now: Date): Promise<void> {
    await this.db.client.session.update({
      where: { id: sessionId },
      data: { lastRefreshedAt: now },
    });
  }

  async revokeSession(sessionId: string, reason: string, now: Date): Promise<void> {
    await this.db.client.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
  }

  /** Every open session of the account ends: its refresh tokens stop working. */
  async revokeAllOf(accountId: string, reason: string, now: Date): Promise<number> {
    const { count } = await this.db.client.session.updateMany({
      where: { accountId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
    return count;
  }
}
