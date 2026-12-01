import { parseCorsOrigins } from '../cors/cors';

/**
 * Rate limits (S-076), each overridable with RATE_LIMIT_<NAME> (e.g.
 * RATE_LIMIT_EXCHANGE_PER_IP_PER_MINUTE=60). Counted per instance, in memory, except the
 * join's daily count per account, which is counted from link_request.
 */
export const DEFAULT_RATE_LIMITS = {
  exchange_per_ip_per_minute: 30,
  exchange_per_identity_per_minute: 10,
  refresh_per_ip_per_minute: 60,
  join_per_account_per_day: 5,
  join_per_ip_per_day: 20,
  claim_per_account_per_hour: 5,
  claim_per_ip_per_hour: 20,
  unlock_per_ip_per_minute: 30,
  encourage_per_servant_per_day: 5,
  integration_per_minute: 1200,
  admin_sign_in_per_ip_per_minute: 20,
  admin_sign_in_per_email_per_minute: 10,
};

export type RateLimits = typeof DEFAULT_RATE_LIMITS;

function rateLimits(env: NodeJS.ProcessEnv): RateLimits {
  const out = { ...DEFAULT_RATE_LIMITS };
  for (const key of Object.keys(out) as (keyof RateLimits)[]) {
    const raw = env[`RATE_LIMIT_${key.toUpperCase()}`];
    if (raw === undefined || raw === '') continue;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(`RATE_LIMIT_${key.toUpperCase()} must be a positive integer`);
    }
    out[key] = value;
  }
  return out;
}

/** Settings read once from the environment. Nothing else reads process.env for these. */
export interface AppConfig {
  environment: string;
  port: number;
  databaseUrl: string;
  version: string;
  logLevel: string;
  sentryDsn?: string;
  /** HMAC key for access tokens. At least 32 characters. */
  authTokenSecret: string;
  /** Hours a day stays open for late marks after it ends (default 24). */
  lateMarkGraceHours: number;
  /** HMAC key for phone numbers: only their HMAC is stored. At least 32 characters. */
  phoneHmacKey: string;
  /** Service account JSON of the makhdoum Firebase project; without it pushes are not sent. */
  fcmServiceAccountJson?: string;
  /**
   * Church Admin's server key for /v1/integration/* (at least 32 characters) and the church
   * it speaks for. Without both, every integration call is refused.
   */
  integrationApiKey?: string;
  integrationTenantId?: string;
  /**
   * Church Admin's `coreEvents` function, and the shared secret that signs every message
   * (at least 32 characters). Without a URL, events are recorded as skipped.
   */
  churchAdminEventsUrl?: string;
  churchAdminEventsSecret?: string;
  /** Origins a browser app may call from (CORS_ORIGINS, comma-separated). Empty: no CORS. */
  corsOrigins: string[];
  rateLimits: RateLimits;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  const authTokenSecret = env.AUTH_TOKEN_SECRET ?? '';
  if (authTokenSecret.length < 32) {
    throw new Error('AUTH_TOKEN_SECRET must be set to at least 32 characters');
  }
  const phoneHmacKey = env.PHONE_HMAC_KEY ?? '';
  if (phoneHmacKey.length < 32) {
    throw new Error('PHONE_HMAC_KEY must be set to at least 32 characters');
  }
  const integrationApiKey = env.INTEGRATION_API_KEY || undefined;
  if (integrationApiKey !== undefined && integrationApiKey.length < 32) {
    throw new Error('INTEGRATION_API_KEY must be at least 32 characters');
  }
  const integrationTenantId = env.INTEGRATION_TENANT_ID || undefined;
  if (integrationTenantId !== undefined && !UUID.test(integrationTenantId)) {
    throw new Error('INTEGRATION_TENANT_ID must be a UUID');
  }
  const churchAdminEventsUrl = env.CHURCH_ADMIN_EVENTS_URL || undefined;
  const churchAdminEventsSecret = env.CHURCH_ADMIN_EVENTS_SECRET || undefined;
  if (churchAdminEventsUrl && (churchAdminEventsSecret ?? '').length < 32) {
    throw new Error('CHURCH_ADMIN_EVENTS_SECRET must be set to at least 32 characters');
  }
  const environment = env.ENVIRONMENT ?? 'local';
  // The Auth Emulator mode skips token signatures: never allowed in production.
  if (environment === 'production' && env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('FIREBASE_AUTH_EMULATOR_HOST must not be set in production');
  }
  return {
    environment,
    port: Number(env.PORT ?? 3000),
    databaseUrl,
    version: env.APP_VERSION ?? env.npm_package_version ?? 'dev',
    logLevel: env.LOG_LEVEL ?? 'info',
    sentryDsn: env.SENTRY_DSN || undefined,
    authTokenSecret,
    lateMarkGraceHours: Number(env.LATE_MARK_GRACE_HOURS ?? 24),
    phoneHmacKey,
    fcmServiceAccountJson: env.FCM_SERVICE_ACCOUNT_JSON || undefined,
    integrationApiKey,
    integrationTenantId,
    churchAdminEventsUrl,
    churchAdminEventsSecret,
    corsOrigins: parseCorsOrigins(env.CORS_ORIGINS, environment),
    rateLimits: rateLimits(env),
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
