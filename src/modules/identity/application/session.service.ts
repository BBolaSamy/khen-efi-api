import { Injectable } from '@nestjs/common';
import { ACCESS_TOKEN_TTL_SECONDS, AccessTokens } from '../../../platform/auth/access-token';
import { ClientApps } from '../../../platform/auth/client-apps';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { logger } from '../../../platform/logging/logger';
import {
  decideRefresh,
  hashRefreshToken,
  newRefreshToken,
  refreshTokenExpiry,
} from '../domain/refresh-token';
import { DeviceRepository } from '../infra/device.repository';
import { SessionRepository } from '../infra/session.repository';

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  /** The signed-in account: the app needs it to remove its own link to a profile. */
  accountId: string;
}

type RefreshOutcome = { ok: true; tokens: SessionTokens } | { ok: false; reason: string };

/** Core sessions: issued after a token exchange, renewed by rotating refresh tokens. */
@Injectable()
export class SessionService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly sessions: SessionRepository,
    private readonly tokens: AccessTokens,
    private readonly clientApps: ClientApps,
    private readonly devices: DeviceRepository,
  ) {}

  /** Starts a session. Runs inside the caller's unit of work. */
  async issue(accountId: string, clientAppKey: string, now = new Date()): Promise<SessionTokens> {
    const app = await this.clientApps.find(clientAppKey);
    if (!app) throw new CoreError('unauthenticated', 'Unknown client app');
    const sessionId = await this.sessions.createSession(accountId, clientAppKey);
    return this.newPair(sessionId, accountId, app.key, app.scopes, now);
  }

  /**
   * Sign-out («تسجيل الخروج»): this session ends, so its refresh token stops working (its
   * access token lapses within 15 minutes). With a device, that install stops receiving pushes.
   * Signing out again changes nothing.
   */
  async signOut(accountId: string, sessionId: string, deviceId?: string, now = new Date()) {
    await this.uow.run({ accountId }, async () => {
      await this.sessions.revokeSession(sessionId, 'signed_out', now);
      if (deviceId) await this.devices.remove(accountId, deviceId);
    });
  }

  /**
   * Exchanges a refresh token for a new pair. Its own unit of work, so that revoking a
   * session on reuse is committed even though the caller receives 401.
   */
  async refresh(refreshToken: string, now = new Date()): Promise<SessionTokens> {
    const outcome = await this.uow.run({}, async (): Promise<RefreshOutcome> => {
      const stored = await this.sessions.findRefreshToken(hashRefreshToken(refreshToken));
      const decision = decideRefresh(
        stored && {
          usedAt: stored.usedAt,
          expiresAt: stored.expiresAt,
          sessionRevokedAt: stored.session.revokedAt,
          accountActive: stored.session.accountActive,
        },
        now,
      );
      if (!stored || decision === 'unknown') return { ok: false, reason: 'unknown' };

      const consumed = decision === 'rotate' && (await this.sessions.consume(stored.id, now));
      if (decision === 'reused' || (decision === 'rotate' && !consumed)) {
        await this.sessions.revokeSession(stored.sessionId, 'refresh_token_reused', now);
        logger.warn({ session_id: stored.sessionId }, 'refresh token reused: session revoked');
        return { ok: false, reason: 'reused' };
      }
      if (decision !== 'rotate') return { ok: false, reason: decision };

      const app = await this.clientApps.find(stored.session.clientAppKey);
      if (!app) return { ok: false, reason: 'unknown_client_app' };
      await this.sessions.touchSession(stored.sessionId, now);
      const tokens = await this.newPair(
        stored.sessionId,
        stored.session.accountId,
        app.key,
        app.scopes,
        now,
      );
      return { ok: true, tokens };
    });
    if (!outcome.ok) throw new CoreError('unauthenticated', 'The refresh token is not valid');
    return outcome.tokens;
  }

  private async newPair(
    sessionId: string,
    accountId: string,
    clientApp: string,
    scopes: string[],
    now: Date,
  ): Promise<SessionTokens> {
    const refreshToken = newRefreshToken();
    await this.sessions.addRefreshToken(
      sessionId,
      hashRefreshToken(refreshToken),
      refreshTokenExpiry(now),
    );
    const accessToken = await this.tokens.sign({ accountId, clientApp, scopes, sessionId }, now);
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS, accountId };
  }
}
