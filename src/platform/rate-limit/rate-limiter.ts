import { Injectable } from '@nestjs/common';
import { CoreError } from '../errors/core-error';

interface Window {
  startedAt: number;
  count: number;
}

const PRUNE_ABOVE = 10_000;

/**
 * Fixed-window counters in memory. One API instance runs today (design section 15), so a
 * shared store is not needed yet; with a second instance each would count separately.
 */
@Injectable()
export class RateLimiter {
  private readonly windows = new Map<string, Window>();

  /** Counts one attempt; throws 429 rate_limited once `limit` is passed within the window. */
  consume(key: string, limit: number, windowMs: number, now = Date.now()): void {
    if (this.windows.size > PRUNE_ABOVE) this.prune(windowMs, now);
    const current = this.windows.get(key);
    const window =
      current && now - current.startedAt < windowMs ? current : { startedAt: now, count: 0 };
    window.count += 1;
    this.windows.set(key, window);
    if (window.count > limit) {
      const retryAfter = Math.ceil((window.startedAt + windowMs - now) / 1000);
      throw new CoreError('rate_limited', undefined, { retry_after_seconds: retryAfter });
    }
  }

  /** For tests. */
  reset(): void {
    this.windows.clear();
  }

  private prune(windowMs: number, now: number): void {
    for (const [key, w] of this.windows) {
      if (now - w.startedAt >= windowMs) this.windows.delete(key);
    }
  }
}
