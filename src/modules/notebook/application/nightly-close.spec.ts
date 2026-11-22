import { CronJob } from 'cron';
import { addDays, dayToClose } from '../../../platform/time/day';

/** Every instant the 00:00 Cairo schedule fires between two instants. */
function fires(fromIso: string, toIso: string): Date[] {
  const job = new CronJob('0 0 * * *', () => undefined, null, false, 'Africa/Cairo');
  const out: Date[] = [];
  let t = new Date(fromIso);
  for (;;) {
    const next = job.cronTime.getNextDateFrom(t).toJSDate();
    if (next > new Date(toIso)) return out;
    out.push(next);
    t = new Date(next.getTime() + 1000);
  }
}

describe('the day the nightly close handles', () => {
  it('just before midnight is the day before yesterday; just after, the day that ended', () => {
    // 21 Nov 2026, winter time (UTC+2).
    expect(dayToClose(new Date('2026-11-21T21:59:00Z'))).toBe('2026-11-20'); // 23:59 on the 21st
    expect(dayToClose(new Date('2026-11-21T22:01:00Z'))).toBe('2026-11-21'); // 00:01 on the 22nd
  });

  it('summer time starts (24 Apr 2026): midnight does not exist, the run at 01:00 closes the 23rd', () => {
    const runs = fires('2026-04-22T12:00:00Z', '2026-04-26T12:00:00Z');
    expect(runs.map((t) => dayToClose(t))).toEqual([
      '2026-04-22',
      '2026-04-23',
      '2026-04-24',
      '2026-04-25',
    ]);
  });

  it('summer time ends (29-30 Oct 2026): the extra run closes nothing new, and no day is skipped', () => {
    const runs = fires('2026-10-27T12:00:00Z', '2026-11-01T12:00:00Z');
    const days = runs.map((t) => dayToClose(t));
    // The schedule fires twice around the repeated hour; the first of the two closes an
    // already closed day, which the close skips.
    expect(days).toEqual([
      '2026-10-27',
      '2026-10-28',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
    ]);
    for (let i = 1; i < days.length; i++) {
      expect(days[i]! >= days[i - 1]!).toBe(true);
      expect(days[i]! <= addDays(days[i - 1]!, 1)).toBe(true);
    }
  });
});
