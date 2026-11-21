/** Settings read once from the environment. Nothing else reads process.env. */
export interface AppConfig {
  environment: string;
  port: number;
  databaseUrl: string;
  version: string;
  logLevel: string;
  sentryDsn?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  return {
    environment: env.ENVIRONMENT ?? 'local',
    port: Number(env.PORT ?? 3000),
    databaseUrl,
    version: env.APP_VERSION ?? env.npm_package_version ?? 'dev',
    logLevel: env.LOG_LEVEL ?? 'info',
    sentryDsn: env.SENTRY_DSN || undefined,
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
