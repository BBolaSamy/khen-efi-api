/** Seconds to wait before the next attempt: 5s, 10s, 20s ... capped at one hour. */
export function retryDelaySeconds(attempts: number): number {
  return Math.min(5 * 2 ** Math.max(attempts - 1, 0), 3600);
}

export const MAX_ATTEMPTS = 8;

export function isLastAttempt(attempts: number, maxAttempts = MAX_ATTEMPTS): boolean {
  return attempts >= maxAttempts;
}
