import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config/config';

/**
 * Small signed tokens that a client carries and gives back (a class invite link). HMAC-SHA256
 * with a key derived from AUTH_TOKEN_SECRET and the token's purpose, so a token made for one
 * purpose never passes for another. Not secret: the payload is readable, only unforgeable.
 */
@Injectable()
export class SignedTokens {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  sign(purpose: string, payload: Record<string, unknown>, expiresAt: Date): string {
    const body = Buffer.from(
      JSON.stringify({ ...payload, exp: Math.floor(expiresAt.getTime() / 1000) }),
    ).toString('base64url');
    return `${body}.${this.mac(purpose, body)}`;
  }

  /** The payload, or null when the token is altered, made for another purpose, or expired. */
  verify(purpose: string, token: string, now = new Date()): Record<string, unknown> | null {
    const [body, mac, extra] = token.split('.');
    if (!body || !mac || extra !== undefined) return null;
    const expected = Buffer.from(this.mac(purpose, body));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      return null;
    }
    if (typeof payload.exp !== 'number' || payload.exp * 1000 <= now.getTime()) return null;
    return payload;
  }

  private mac(purpose: string, body: string): string {
    const key = createHmac('sha256', this.config.authTokenSecret)
      .update(`purpose:${purpose}`)
      .digest();
    return createHmac('sha256', key).update(body).digest('base64url');
  }
}
