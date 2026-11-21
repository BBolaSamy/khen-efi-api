import { loadConfig } from './config';

const base = {
  DATABASE_URL: 'postgresql://core_app@localhost/core',
  AUTH_TOKEN_SECRET: 'x'.repeat(32),
  PHONE_HMAC_KEY: 'p'.repeat(32),
};

describe('loadConfig', () => {
  it('reads the settings with defaults', () => {
    expect(loadConfig(base)).toMatchObject({ environment: 'local', port: 3000 });
  });

  it('requires a token secret of at least 32 characters', () => {
    expect(() => loadConfig({ ...base, AUTH_TOKEN_SECRET: 'short' })).toThrow(/AUTH_TOKEN_SECRET/);
  });

  it('requires a phone HMAC key of at least 32 characters', () => {
    expect(() => loadConfig({ ...base, PHONE_HMAC_KEY: 'short' })).toThrow(/PHONE_HMAC_KEY/);
  });

  it('refuses the Firebase Auth Emulator in production', () => {
    expect(() =>
      loadConfig({ ...base, ENVIRONMENT: 'production', FIREBASE_AUTH_EMULATOR_HOST: 'x:9099' }),
    ).toThrow(/must not be set in production/);
    expect(() =>
      loadConfig({ ...base, ENVIRONMENT: 'staging', FIREBASE_AUTH_EMULATOR_HOST: 'x:9099' }),
    ).not.toThrow();
  });
});
