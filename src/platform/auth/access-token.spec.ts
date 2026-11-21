import { SignJWT } from 'jose';
import type { AppConfig } from '../config/config';
import { CoreError } from '../errors/core-error';
import { AccessClaims, AccessTokens } from './access-token';

const secret = 'unit-test-secret-0123456789abcdefghij';
const tokens = new AccessTokens({ authTokenSecret: secret } as AppConfig);
const claims: AccessClaims = {
  accountId: '0193a000-0000-7000-8000-000000000001',
  clientApp: 'makhdoum-app',
  scopes: ['profiles', 'notebook'],
  sessionId: '0193a000-0000-7000-8000-000000000099',
};

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as CoreError).code;
  }
}

describe('AccessTokens', () => {
  const issued = new Date('2026-11-21T10:00:00Z');

  it('round-trips the account, client app, scopes and session', async () => {
    const token = await tokens.sign(claims, issued);
    await expect(tokens.verify(token, new Date('2026-11-21T10:14:00Z'))).resolves.toEqual(claims);
  });

  it('expires after 15 minutes with token_expired', async () => {
    const token = await tokens.sign(claims, issued);
    expect(await codeOf(tokens.verify(token, new Date('2026-11-21T10:15:01Z')))).toBe(
      'token_expired',
    );
  });

  it('refuses a token signed with another key', async () => {
    const other = new AccessTokens({ authTokenSecret: `${secret}-other` } as AppConfig);
    const token = await other.sign(claims, issued);
    expect(await codeOf(tokens.verify(token, issued))).toBe('unauthenticated');
  });

  it('refuses garbage and a tampered payload', async () => {
    expect(await codeOf(tokens.verify('not.a.token', issued))).toBe('unauthenticated');
    const token = await tokens.sign(claims, issued);
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'someone-else' })).toString('base64url');
    expect(await codeOf(tokens.verify(`${h}.${forged}.${s}`, issued))).toBe('unauthenticated');
  });

  it('refuses a correctly signed token without the expected claims', async () => {
    const key = new TextEncoder().encode(secret);
    const bare = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('core-api')
      .setAudience('core-api')
      .setExpirationTime('5m')
      .sign(key);
    expect(await codeOf(tokens.verify(bare))).toBe('unauthenticated');
  });
});
