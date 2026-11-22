import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';
import { Day, dayToDate } from '../../../platform/time/day';

/** mark_event: immutable history of accepted marks, one per (profile, op_id). */
@Injectable()
export class MarkEventRepository {
  constructor(private readonly db: Db) {}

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
