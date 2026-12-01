import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { TrafficCounter } from '../application/traffic-counter';
import { UNKNOWN_ROUTE } from '../domain/traffic';

/**
 * Counts every request when its answer is sent (S-104), the refused ones too: the client
 * app from the session (or "integration" for the server key, "none" without either), the
 * route template that matched (never the path, which can carry ids), the status and the time.
 */
@Injectable()
export class TrafficMiddleware implements NestMiddleware {
  constructor(private readonly counter: TrafficCounter) {}

  use(req: AuthRequest, res: Response, next: NextFunction): void {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const route = (req.route as { path?: unknown } | undefined)?.path;
      this.counter.record({
        clientApp: req.auth?.clientApp ?? (req.coreSystem ? 'integration' : 'none'),
        method: req.method,
        route: typeof route === 'string' ? `${req.baseUrl ?? ''}${route}` : UNKNOWN_ROUTE,
        status: res.statusCode,
        ms: Number(process.hrtime.bigint() - started) / 1e6,
      });
    });
    next();
  }
}
