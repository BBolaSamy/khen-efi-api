import { corsOptions, originAllowed, parseCorsOrigins } from './cors';

describe('S-093 CORS for browser apps', () => {
  it('reads a comma-separated list of origins, lower-cased, and nothing when unset', () => {
    expect(parseCorsOrigins(undefined, 'staging')).toEqual([]);
    expect(parseCorsOrigins('', 'staging')).toEqual([]);
    expect(parseCorsOrigins(' https://Admin.Example.org , http://localhost:* ', 'staging')).toEqual(
      ['https://admin.example.org', 'http://localhost:*'],
    );
  });

  it('refuses a value that is not an origin', () => {
    expect(() => parseCorsOrigins('https://admin.example.org/app', 'staging')).toThrow(
      /CORS_ORIGINS/,
    );
    expect(() => parseCorsOrigins('*', 'staging')).toThrow(/CORS_ORIGINS/);
    expect(() => parseCorsOrigins('admin.example.org', 'staging')).toThrow(/CORS_ORIGINS/);
  });

  it('refuses a development origin in production', () => {
    expect(() => parseCorsOrigins('http://localhost:*', 'production')).toThrow(/production/);
    expect(() => parseCorsOrigins('http://127.0.0.1:8080', 'production')).toThrow(/production/);
    expect(parseCorsOrigins('https://admin.example.org', 'production')).toEqual([
      'https://admin.example.org',
    ]);
  });

  it('allows an exact origin, and any port only where the entry says :*', () => {
    const allowed = ['https://admin.example.org', 'http://localhost:*'];
    expect(originAllowed(allowed, 'https://admin.example.org')).toBe(true);
    expect(originAllowed(allowed, 'https://ADMIN.example.org')).toBe(true);
    expect(originAllowed(allowed, 'http://localhost:5173')).toBe(true);
    expect(originAllowed(allowed, 'https://admin.example.org:8443')).toBe(false);
    expect(originAllowed(allowed, 'http://admin.example.org')).toBe(false);
    expect(originAllowed(allowed, 'https://evil.example.org')).toBe(false);
    expect(originAllowed(allowed, 'http://localhost.evil.org:80')).toBe(false);
    expect(originAllowed(allowed, 'http://localhost')).toBe(false);
  });

  it('allows no cookies, and exposes the headers the apps read', () => {
    const options = corsOptions(['https://admin.example.org']);
    expect(options.credentials).toBe(false);
    expect(options.exposedHeaders).toEqual(['ETag', 'X-Request-Id', 'Retry-After']);
    expect(options.allowedHeaders).not.toContain('X-Integration-Key');
    // What the makhdoum repo's core_domain sends on every call (Church Admin's web build).
    expect(options.allowedHeaders).toEqual(
      expect.arrayContaining(['X-Request-Id', 'X-Client-App', 'X-Client-Version']),
    );
  });
});
