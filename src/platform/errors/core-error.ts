import { defaultMessage, ERROR_STATUS, ErrorCode } from './error-codes';

/** A known error. Throw it anywhere; the global filter turns it into the contract's shape. */
export class CoreError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message ?? defaultMessage(code));
    this.name = 'CoreError';
    this.status = ERROR_STATUS[code];
  }
}
