import { CoreError } from '../errors/core-error';
import { RateLimiter } from './rate-limiter';

describe('RateLimiter', () => {
  it('allows up to the limit in a window, then answers rate_limited with a retry time', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 3; i++) limiter.consume('ip:1', 3, 60_000, 1_000);
    try {
      limiter.consume('ip:1', 3, 60_000, 21_000);
      throw new Error('expected rate_limited');
    } catch (error) {
      expect((error as CoreError).code).toBe('rate_limited');
      expect((error as CoreError).details).toEqual({ retry_after_seconds: 40 });
    }
  });

  it('starts a new window once the old one has passed', () => {
    const limiter = new RateLimiter();
    limiter.consume('k', 1, 60_000, 0);
    expect(() => limiter.consume('k', 1, 60_000, 60_000)).not.toThrow();
  });

  it('counts keys separately', () => {
    const limiter = new RateLimiter();
    limiter.consume('a', 1, 60_000, 0);
    expect(() => limiter.consume('b', 1, 60_000, 0)).not.toThrow();
  });
});
