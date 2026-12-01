import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CairoCron } from '../../../platform/jobs/cairo-cron';
import { JobRunner } from '../../../platform/jobs/job-runner';
import { logger } from '../../../platform/logging/logger';
import { addDays, cairoToday, type Day } from '../../../platform/time/day';
import { TRAFFIC_KEEP_DAYS, TrafficRow, TrafficTally } from '../domain/traffic';
import { RequestCountRepository } from '../infra/request-count.repository';

const FLUSH_MS = 60_000;
const TRAFFIC_RETENTION = 'traffic-retention';

/**
 * The API's traffic (S-104): every request is counted in memory, by Cairo day, client app,
 * method, route template and status class, and the counts are added to request_count once
 * a minute and when the service stops. No IP, no user, no path. A daily job forgets days
 * older than 400. A failed write keeps its counts for the next one.
 */
@Injectable()
export class TrafficCounter implements OnModuleInit, OnApplicationShutdown {
  private readonly tally = new TrafficTally();
  private timer?: NodeJS.Timeout;
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: RequestCountRepository,
    private readonly jobs: JobRunner,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.flush(), FLUSH_MS);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.flush();
  }

  record(
    r: { clientApp: string; method: string; route: string; status: number; ms: number },
    now = new Date(),
  ): void {
    this.tally.add({ ...r, day: cairoToday(now) });
  }

  /** Writes what was counted since the last flush. One flush at a time. */
  flush(): Promise<void> {
    const before = this.flushing;
    const next = (async () => {
      await before;
      const rows: TrafficRow[] = this.tally.drain();
      if (rows.length === 0) return;
      try {
        await this.uow.run({}, () => this.repo.add(rows));
      } catch (error) {
        this.tally.restore(rows);
        logger.warn({ err: error, rows: rows.length }, 'traffic counts kept for the next flush');
      }
    })();
    this.flushing = next;
    return next;
  }

  @CairoCron('15 3 * * *', TRAFFIC_RETENTION)
  async onSchedule(): Promise<void> {
    await this.jobs.run(TRAFFIC_RETENTION, async () => {
      await this.prune(new Date());
    });
  }

  /** Forgets the days older than 400 before `now`'s Cairo day. Returns how many rows went. */
  prune(now: Date): Promise<number> {
    const keepFrom: Day = addDays(cairoToday(now), -TRAFFIC_KEEP_DAYS);
    return this.uow.run({}, () => this.repo.deleteBefore(keepFrom));
  }

  /** The counts of these days; inside the caller's unit of work. */
  read(from: Day, to: Day): Promise<TrafficRow[]> {
    return this.repo.between(from, to);
  }
}
