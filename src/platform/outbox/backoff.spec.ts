import { isLastAttempt, retryDelaySeconds } from './backoff';

describe('outbox backoff', () => {
  it('doubles from five seconds and stops at one hour', () => {
    expect([1, 2, 3, 4].map(retryDelaySeconds)).toEqual([5, 10, 20, 40]);
    expect(retryDelaySeconds(20)).toBe(3600);
  });

  it('marks the event failed after the last attempt', () => {
    expect(isLastAttempt(7, 8)).toBe(false);
    expect(isLastAttempt(8, 8)).toBe(true);
  });
});
