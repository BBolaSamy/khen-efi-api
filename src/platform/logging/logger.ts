import pino, { DestinationStream, Logger } from 'pino';
import { RequestContext } from '../context/request-context';

/**
 * Keys never written to a log, at any depth we know of. Tokens, phones and names are
 * personal or secret; bodies are never logged at all.
 */
export const REDACTED_KEYS = [
  'authorization',
  'token',
  'id_token',
  'access_token',
  'refresh_token',
  'password',
  'secret',
  'phone',
  'phones',
  'name',
  'display_name',
  'displayName',
  'first_name',
  'last_name',
  'typed_name',
  'push_token',
  'pushToken',
  'code',
  'confirm',
  'pin',
  'invite',
  'choice',
  'email',
  'birth_date',
  'x-integration-key',
  'x-core-signature',
  'cookie',
];

const REDACT_PATHS = REDACTED_KEYS.flatMap((k) => [k, `*.${k}`, `*.*.${k}`]);

/** One JSON object per line, with request_id, account_id and profile_id when known. */
export function createLogger(level = 'info', destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      base: { service: 'core-api' },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      mixin() {
        const store = RequestContext.current();
        if (!store) return {};
        return {
          ...(store.requestId && { request_id: store.requestId }),
          ...(store.scope?.accountId && { account_id: store.scope.accountId }),
          ...(store.scope?.profileId && { profile_id: store.scope.profileId }),
        };
      },
    },
    destination,
  );
}

export const logger: Logger = createLogger(process.env.LOG_LEVEL ?? 'info');
