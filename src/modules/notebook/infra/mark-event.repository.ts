import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';
import { Day, dayToDate } from '../../../platform/time/day';

/** mark_event: immutable history of accepted marks, one per (profile, op_id). */
@Injectable()
export class MarkEventRepository {
  constructor(private readonly db: Db) {}

  /** The dashboard (S-102): the Cairo day of each profile's latest mark; absent: never. */
  async lastMarkDays(profileIds: string[]): Promise<Map<string, Day>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.$queryRaw<{ profile_id: string; day: string }[]>`
      SELECT profile_id::text AS profile_id,
             to_char((max(created_at) AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD') AS day
        FROM mark_event
       WHERE profile_id = ANY(${profileIds}::uuid[])
       GROUP BY profile_id`;
    return new Map(rows.map((r) => [r.profile_id, r.day]));
  }

  /** What the first request with this op_id returned, or null. */
  async responseFor(profileId: string, opId: string): Promise<unknown> {
    const row = await this.db.client.markEvent.findUnique({
      where: { profileId_opId: { profileId, opId } },
      select: { response: true },
    });
    return row?.response ?? null;
  }

  async record(input: {
    tenantId: string;
    profileId: string;
    opId: string;
    day: Day;
    item: string;
    value: number;
    response: unknown;
  }): Promise<void> {
    await this.db.client.markEvent.create({
      data: {
        tenantId: input.tenantId,
        profileId: input.profileId,
        opId: input.opId,
        day: dayToDate(input.day),
        item: input.item,
        value: input.value,
        response: input.response as Prisma.InputJsonValue,
      },
    });
  }
}
