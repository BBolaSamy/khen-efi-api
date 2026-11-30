import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Response } from 'express';
import { RequestContext } from '../context/request-context';
import { logger } from '../logging/logger';
import { captureError } from '../logging/sentry';
import { CoreError } from './core-error';
import { ErrorCode } from './error-codes';

/** Status codes Nest or Express raise themselves, mapped to contract codes. */
const CODE_FOR_STATUS: Record<number, ErrorCode> = {
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  422: 'validation_failed',
  429: 'rate_limited',
};

function codeForHttpStatus(status: number): ErrorCode {
  return (
    CODE_FOR_STATUS[status] ?? (status >= 400 && status < 500 ? 'bad_request' : 'internal_error')
  );
}

/**
 * Every error leaves the service in one shape:
 * { error: { code, message, details }, request_id }. No stack trace ever leaves.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const requestId = RequestContext.current()?.requestId ?? 'req_unknown';
    const known = this.toCoreError(exception);

    if (known.status >= 500) {
      logger.error({ err: exception }, 'unhandled error');
      captureError(exception);
    }

    response.status(known.status).json({
      error: { code: known.code, message: known.message, details: known.details },
      request_id: requestId,
    });
  }

  private toCoreError(exception: unknown): CoreError {
    if (exception instanceof CoreError) return exception;
    if (exception instanceof HttpException) {
      const code = codeForHttpStatus(exception.getStatus());
      return new CoreError(code, code === 'internal_error' ? undefined : exception.message);
    }
    // Express's body parsers (a body over its limit, e.g. a photo over 300 KB) say so with a
    // 4xx status: the client's mistake, never a 500.
    const parser = exception as { type?: unknown; status?: unknown } | null;
    if (parser && typeof parser.type === 'string' && typeof parser.status === 'number') {
      if (parser.type === 'entity.too.large') {
        return new CoreError('validation_failed', 'The body is too large', {
          fields: [{ field: 'body', problems: ['the body is over the size this route takes'] }],
        });
      }
      if (parser.status >= 400 && parser.status < 500) {
        return new CoreError(codeForHttpStatus(parser.status), 'The body could not be read');
      }
    }
    return new CoreError('internal_error');
  }
}
