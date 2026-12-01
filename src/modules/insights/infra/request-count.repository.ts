import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';
import { dateToDay, dayToDate, type Day } from '../../../platform/time/day';
import type { TrafficRow } from '../domain/traffic';

/** request_count (S-104): the server's counts per day; no church, no person. */
@Injectable()
export class RequestCountRepository {
  constructor(private readonly db: Db) {}

  /** Adds these counts to what each day already holds. */
  async add(rows: TrafficRow[]): Promise<void> {
    if (rows.length === 0) return;
    const values = rows.map(
      (r) =>
        Prisma.sql`(${dayToDate(r.day)}::date, ${r.clientApp}, ${r.method}, ${r.route}, ${r.statusClass}::smallint, ${r.requests}::int, ${r.totalMs}::bigint)`,
    );
    await this.db.client.$executeRaw`
      INSERT INTO request_count (day, client_app, method, route, status_class, requests, total_ms)
      VALUES ${Prisma.join(values)}
      ON CONFLICT (day, client_app, method, route, status_class) DO UPDATE
        SET requests = request_count.requests + EXCLUDED.requests,
            total_ms = request_count.total_ms + EXCLUDED.total_ms`;
  }

  async between(from: Day, to: Day): Promise<TrafficRow[]> {
    const rows = await this.db.client.requestCount.findMany({
      where: { day: { gte: dayToDate(from), lte: dayToDate(to) } },
    });
    return rows.map((r) => ({
      day: dateToDay(r.day),
      clientApp: r.clientApp,
      method: r.method,
      route: r.route,
      statusClass: r.statusClass,
      requests: r.requests,
      totalMs: Number(r.totalMs),
    }));
  }

  /** Forgets the days before this one. */
  async deleteBefore(day: Day): Promise<number> {
    const r = await this.db.client.requestCount.deleteMany({
      where: { day: { lt: dayToDate(day) } },
    });
    return r.count;
  }
}
