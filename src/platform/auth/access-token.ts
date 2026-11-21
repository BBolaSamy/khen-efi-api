import { Inject, Injectable } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import { APP_CONFIG, AppConfig } from '../config/config';
import { CoreError } from '../errors/core-error';

/** What an access token carries. Permissions on people come from data, never from here. */
export interface AccessClaims {
  accountId: string;
  clientApp: string;
  scopes: string[];
  sessionId: string;
}

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ISSUER = 'core-api';
const AUDIENCE = 'core-api';

/** Signs and verifies Core access tokens (HS256, 15 minutes). */
@Injectable()
export class AccessTokens {
  private readonly key: Uint8Array;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.key = new TextEncoder().encode(config.authTokenSecret);
  }

  sign(claims: AccessClaims, now = new Date()): Promise<string> {
    const iat = Math.floor(now.getTime() / 1000);
    return new SignJWT({ app: claims.clientApp, scopes: claims.scopes, sid: claims.sessionId })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.accountId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(iat)
      .setExpirationTime(iat + ACCESS_TOKEN_TTL_SECONDS)
      .sign(this.key);
  }

  /** Throws token_expired for an expired token and unauthenticated for anything else wrong. */
  async verify(token: string, now = new Date()): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
        currentDate: now,
      });
      const { sub, app, scopes, sid } = payload;
      if (
        typeof sub !== 'string' ||
        typeof app !== 'string' ||
        typeof sid !== 'string' ||
        !Array.isArray(scopes) ||
        !scopes.every((s) => typeof s === 'string')
      ) {
        throw new CoreError('unauthenticated');
      }
      return { accountId: sub, clientApp: app, scopes: scopes, sessionId: sid };
    } catch (error) {
      if (error instanceof errors.JWTExpired) throw new CoreError('token_expired');
      if (error instanceof CoreError) throw error;
      throw new CoreError('unauthenticated');
    }
  }
}
