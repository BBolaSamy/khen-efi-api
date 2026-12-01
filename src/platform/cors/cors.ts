import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

/**
 * Browser apps (Church Admin's web build, the core-admin dashboard) may call the API only from
 * the origins in CORS_ORIGINS (S-093). The mobile apps send no Origin and are not affected.
 * Sign-in is a bearer token, never a cookie, so no credentials are allowed.
 */

/** `https://host[:port]`, or `http://localhost:*` for a development server on any port. */
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:(\d{1,5}|\*))?$/;
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/;

export function parseCorsOrigins(value: string | undefined, environment: string): string[] {
  const origins = (value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const origin of origins) {
    if (!ORIGIN.test(origin)) {
      throw new Error(`CORS_ORIGINS: "${origin}" is not an origin like https://admin.example.org`);
    }
    if (environment === 'production' && LOCAL.test(origin)) {
      throw new Error(`CORS_ORIGINS: "${origin}" is a development origin, refused in production`);
    }
  }
  return origins;
}

export function originAllowed(allowed: readonly string[], origin: string): boolean {
  const asked = origin.toLowerCase();
  return allowed.some((entry) => {
    if (!entry.endsWith(':*')) return entry === asked;
    const prefix = entry.slice(0, -1);
    return asked.startsWith(prefix) && /^\d{1,5}$/.test(asked.slice(prefix.length));
  });
}

export function corsOptions(allowed: readonly string[]): CorsOptions {
  return {
    origin: (origin, callback) =>
      callback(null, origin !== undefined && originAllowed(allowed, origin)),
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    // The last three are sent by the makhdoum repo's core_domain package on every call
    // (core_http.dart), which Church Admin's web build reuses; the API reads none of them.
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'If-None-Match',
      'X-App-Version',
      'X-Request-Id',
      'X-Client-App',
      'X-Client-Version',
    ],
    exposedHeaders: ['ETag', 'X-Request-Id', 'Retry-After'],
    credentials: false,
    maxAge: 600,
  };
}
