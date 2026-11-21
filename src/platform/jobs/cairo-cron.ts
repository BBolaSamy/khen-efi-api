import { Cron } from '@nestjs/schedule';

export const CAIRO = 'Africa/Cairo';

/** A cron schedule read in Cairo time, whatever the server's clock zone. */
export function CairoCron(expression: string, name: string): MethodDecorator {
  return Cron(expression, { name, timeZone: CAIRO });
}

/** `nightly-close` -> `HEARTBEAT_URL_NIGHTLY_CLOSE` */
export function heartbeatEnvName(job: string): string {
  return `HEARTBEAT_URL_${job.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
}
