import { cairoDayStart } from '../../src/platform/time/day';
import { MIDNIGHT_MARGIN_MS, msToWaitBeforeMidnight } from './clear-of-midnight';

/**
 * S-108: many test files take "today" once, when they load, and the server takes it on every
 * call. A file that runs across Cairo midnight then disagrees with the server about the day
 * (seen in QA C-5). Before each test file loads, the setup waits out the last minutes of the
 * Cairo day, so no file runs across midnight.
 */
describe('S-108 no test file starts just before Cairo midnight', () => {
  const midnight = cairoDayStart('2026-12-03').getTime();
  const wait = (msBeforeMidnight: number) =>
    msToWaitBeforeMidnight(new Date(midnight - msBeforeMidnight));

  it('waits until a second after midnight when midnight is closer than the margin', () => {
    expect(wait(60_000)).toBe(61_000);
    expect(wait(1)).toBe(1_001);
    expect(wait(MIDNIGHT_MARGIN_MS - 1)).toBe(MIDNIGHT_MARGIN_MS + 999);
  });

  it('does not wait when midnight is the margin away or more, or has just passed', () => {
    expect(wait(MIDNIGHT_MARGIN_MS)).toBe(0);
    expect(wait(6 * 3_600_000)).toBe(0);
    expect(wait(0)).toBe(0);
    expect(wait(-5_000)).toBe(0);
  });

  it('the margin is longer than any test file takes', () => {
    // The slowest integration file takes about 10 seconds; the margin leaves room to spare.
    expect(MIDNIGHT_MARGIN_MS).toBeGreaterThanOrEqual(3 * 60_000);
  });

  it('finds the real midnight on the days summer time starts and ends', () => {
    // 24 April 2026 lasts 23 hours and 29 October 2026 lasts 25 (Africa/Cairo).
    const spring = cairoDayStart('2026-04-25').getTime();
    expect(spring - cairoDayStart('2026-04-24').getTime()).toBe(23 * 3_600_000);
    expect(msToWaitBeforeMidnight(new Date(spring - 30_000))).toBe(31_000);
    const autumn = cairoDayStart('2026-10-30').getTime();
    expect(autumn - cairoDayStart('2026-10-29').getTime()).toBe(25 * 3_600_000);
    expect(msToWaitBeforeMidnight(new Date(autumn - 30_000))).toBe(31_000);
  });
});
