import { addDays, cairoDayStart, cairoToday } from '../../src/platform/time/day';

/**
 * S-108: no test file runs across Cairo midnight.
 *
 * Many test files take "today" once, when they load (`const today = cairoToday()`), and the
 * server takes it on every call. A file that runs across midnight then disagrees with the
 * server about the day, and its assertions fail (QA C-5 did). The integration and end-to-end
 * setup (`env.ts`) calls `waitUntilClearOfMidnight()` before each test file loads: within the
 * margin of midnight it waits until just after it. The slowest file takes about 10 seconds.
 */
export const MIDNIGHT_MARGIN_MS = 3 * 60_000;

/** How long to wait before a test file may load: 0, or until a second after Cairo midnight. */
export function msToWaitBeforeMidnight(now: Date = new Date()): number {
  const left = cairoDayStart(addDays(cairoToday(now), 1)).getTime() - now.getTime();
  return left < MIDNIGHT_MARGIN_MS ? left + 1_000 : 0;
}

/** Jest setup files cannot await, so this blocks the worker for the wait (rarely, briefly). */
export function waitUntilClearOfMidnight(): void {
  const ms = msToWaitBeforeMidnight();
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
