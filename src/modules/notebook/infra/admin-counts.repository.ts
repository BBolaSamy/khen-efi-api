import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { Day } from '../../../platform/time/day';

export interface NotebookCounts {
  /** Per Cairo day (YYYY-MM-DD); a day with nothing is absent. */
  perDay: {
    /** Marks sent that day (mark_event, by when they arrived). */
    marks: Map<Day, number>;
    /** Profiles that sent at least one mark that day. */
    activeProfiles: Map<Day, number>;
    /** Days judged complete, by the day itself. */
    completeDays: Map<Day, number>;
  };
  /** Profiles that marked since each instant. */
  activeProfiles: { day: number; week: number; month: number };
}

/**
 * The dashboard's numbers from notebook's tables (S-101): counts only, never a mark or a
 * profile. Runs in system mode for the church.
 */
@Injectable()
export class NotebookAdminCountsRepository {
  constructor(private readonly db: Db) {}

  async counts(
    tenantId: string,
    from: Day,
    to: Day,
    since: { day: Date; week: Date; month: Date },
  ): Promise<NotebookCounts> {
    const tx = this.db.client;
    const marks = await tx.$queryRaw<{ day: string; marks: number; profiles: number }[]>`
      SELECT to_char((created_at AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD') AS day,
             count(*)::int AS marks, count(DISTINCT profile_id)::int AS profiles
        FROM mark_event
       WHERE tenant_id = ${tenantId}::uuid
         AND created_at >= (${from}::date)::timestamp AT TIME ZONE 'Africa/Cairo'
         AND created_at < (${to}::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo'
       GROUP BY 1`;
    const complete = await tx.$queryRaw<{ day: string; n: number }[]>`
      SELECT to_char(day, 'YYYY-MM-DD') AS day, count(*)::int AS n
        FROM day_log
       WHERE tenant_id = ${tenantId}::uuid AND complete
         AND day BETWEEN ${from}::date AND ${to}::date
       GROUP BY 1`;
    const [active] = await tx.$queryRaw<{ day: number; week: number; month: number }[]>`
      SELECT
        count(DISTINCT profile_id) FILTER (WHERE created_at >= ${since.day})::int AS day,
        count(DISTINCT profile_id) FILTER (WHERE created_at >= ${since.week})::int AS week,
        count(DISTINCT profile_id)::int AS month
        FROM mark_event
       WHERE tenant_id = ${tenantId}::uuid AND created_at >= ${since.month}`;
    return {
      perDay: {
        marks: new Map(marks.map((r) => [r.day, r.marks])),
        activeProfiles: new Map(marks.map((r) => [r.day, r.profiles])),
        completeDays: new Map(complete.map((r) => [r.day, r.n])),
      },
      activeProfiles: { day: active?.day ?? 0, week: active?.week ?? 0, month: active?.month ?? 0 },
    };
  }
}
