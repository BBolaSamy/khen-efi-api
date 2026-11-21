import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { Day, dayToDate } from '../../../shared/day';
import type { Marks } from '../domain/day';

export interface DayLogRecord {
  day: Day;
  programVersionId: string;
  marks: Marks;
  complete: boolean;
}

/** day_log. One profile at a time under row-level security. */
@Injectable()
export class DayLogRepository {
  constructor(private readonly db: Db) {}

  async find(profileId: string, day: Day): Promise<DayLogRecord | null> {
    const row = await this.db.client.dayLog.findUnique({
      where: { profileId_day: { profileId, day: dayToDate(day) } },
    });
    if (!row) return null;
    return {
      day,
      programVersionId: row.programVersionId,
      marks: row.marks as Marks,
      complete: row.complete,
    };
  }
}
