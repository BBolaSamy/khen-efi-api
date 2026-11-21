import * as Sentry from '@sentry/node';

let enabled = false;

/** Sends errors to Sentry when SENTRY_DSN is set. Without it, nothing happens. */
export function initSentry(dsn: string | undefined, environment: string, release: string): void {
  if (!dsn) return;
  Sentry.init({ dsn, environment, release, sendDefaultPii: false, tracesSampleRate: 0 });
  enabled = true;
}

export function captureError(error: unknown, tags: Record<string, string> = {}): void {
  if (!enabled) return;
  Sentry.captureException(error, { tags });
}

/** For tests. */
export function sentryEnabled(): boolean {
  return enabled;
}
