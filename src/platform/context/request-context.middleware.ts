import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../logging/logger';
import { RequestContext } from './request-context';
import { newRequestId, REQUEST_ID_HEADER } from './request-id';

interface ScopedRequest extends Request {
  coreScope?: { accountId?: string; profileId?: string };
}

/**
 * Opens the context of one HTTP request: a new request id, returned in X-Request-Id and
 * in error bodies, and one access-log line when the response is sent (path only: query
 * strings and bodies are never logged).
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: ScopedRequest, res: Response, next: NextFunction): void {
    const requestId = newRequestId();
    const started = process.hrtime.bigint();
    res.setHeader(REQUEST_ID_HEADER, requestId);
    res.on('finish', () => {
      logger.info(
        {
          request_id: requestId,
          account_id: req.coreScope?.accountId,
          profile_id: req.coreScope?.profileId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          duration_ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
        },
        'request',
      );
    });
    RequestContext.run({ origin: 'http', requestId }, next);
  }
}
