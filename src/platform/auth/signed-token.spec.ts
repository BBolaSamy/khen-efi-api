import type { AppConfig } from '../config/config';
import { SignedTokens } from './signed-token';

const tokens = new SignedTokens({
  authTokenSecret: 'signed-token-test-secret-0123456789ab',
} as AppConfig);
const later = new Date(Date.now() + 60_000);

describe('SignedTokens', () => {
  it('gives back the payload of a token it signed', () => {
    const token = tokens.sign('invite', { c: 'cohort-1' }, later);
    expect(tokens.verify('invite', token)).toMatchObject({ c: 'cohort-1' });
  });

  it('refuses an expired token, an altered one, and one made for another purpose', () => {
    const token = tokens.sign('invite', { c: 'cohort-1' }, later);
    expect(tokens.verify('invite', token, new Date(later.getTime() + 1000))).toBeNull();
    const [body, mac] = token.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ c: 'cohort-2', exp: 9e9 })).toString('base64url');
    expect(tokens.verify('invite', `${forged}.${mac}`)).toBeNull();
    expect(tokens.verify('invite', `${body}.${mac.slice(0, -2)}xx`)).toBeNull();
    expect(tokens.verify('claim', token)).toBeNull();
    expect(tokens.verify('invite', 'garbage')).toBeNull();
  });
});
