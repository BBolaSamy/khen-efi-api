import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { dateToDay, Day, dayToDate } from '../../../platform/time/day';
import { isMarked, type Marks } from '../domain/day';

export interface DayLogRecord {
  day: Day;
  programVersionId: string;
  /** The personal rule the day was judged by; null for the program's default. */
  ruleVersionId: string | null;
  marks: Marks;
  complete: boolean;
  /** Items of the day's rule that reached their target (S-086). */
  itemsDone: number;
}

/** day_log. One profile at a time under row-level security. */
@Injectable()
export class DayLogRepository {
  constructor(private readonly db: Db) {}

  /** The latest marked day of a church (the restore check). */
  async latestDay(tenantId: string): Promise<Day | null> {
    const row = await this.db.client.dayLog.aggregate({
      where: { tenantId },
      _max: { day: true },
    });
    return row._max.day ? dateToDay(row._max.day) : null;
  }

  /** The marks of these profiles on one day; a profile with no row has none. */
  async marksOn(profileIds: string[], day: Day): Promise<Map<string, Marks>> {
    const rows = await this.db.client.dayLog.findMany({
      where: { profileId: { in: profileIds }, day: dayToDate(day) },
      select: { profileId: true, marks: true },
    });
    return new Map(rows.map((r) => [r.profileId, r.marks as Marks]));
  }

  async find(profileId: string, day: Day): Promise<DayLogRecord | null> {
    const row = await this.db.client.dayLog.findUnique({
      where: { profileId_day: { profileId, day: dayToDate(day) } },
    });
    if (!row) return null;
    return {
      day,
      programVersionId: row.programVersionId,
      ruleVersionId: row.ruleVersionId,
      marks: row.marks as Marks,
      complete: row.complete,
      itemsDone: row.itemsDone,
    };
  }

  /**
   * The day's row, created with the version in force if missing, and locked until the
   * transaction ends: two marks on the same day are applied one after the other.
   */
  async lockOrCreate(input: {
    tenantId: string;
    profileId: string;
    day: Day;
    programVersionId: string;
    ruleVersionId: string | null;
  }): Promise<DayLogRecord> {
    const day = dayToDate(input.day);
    await this.db.client.$executeRaw`
      INSERT INTO day_log (tenant_id, profile_id, day, program_version_id, rule_version_id)
      VALUES (${input.tenantId}::uuid, ${input.profileId}::uuid, ${day}::date,
              ${input.programVersionId}::uuid, ${input.ruleVersionId}::uuid)
      ON CONFLICT (profile_id, day) DO NOTHING`;
    const [row] = await this.db.client.$queryRaw<
      {
        program_version_id: string;
        rule_version_id: string | null;
        marks: Marks;
        complete: boolean;
        items_done: number;
      }[]
    >`
      SELECT program_version_id, rule_version_id, marks, complete, items_done FROM day_log
       WHERE profile_id = ${input.profileId}::uuid AND day = ${day}::date
         FOR UPDATE`;
    if (!row) throw new Error('day_log row vanished under its lock');
    return {
      day: input.day,
      programVersionId: row.program_version_id,
      ruleVersionId: row.rule_version_id,
      marks: row.marks,
      complete: row.complete,
      itemsDone: row.items_done,
    };
  }

  async save(
    profileId: string,
    day: Day,
    marks: Marks,
    complete: boolean,
    itemsDone: number,
  ): Promise<void> {
    await this.db.client.dayLog.update({
      where: { profileId_day: { profileId, day: dayToDate(day) } },
      data: { marks: marks, complete, itemsDone },
    });
  }

  /** Sets the items reached of one day (progress:rebuild, for days written before S-086). */
  async setItemsDone(profileId: string, day: Day, itemsDone: number): Promise<void> {
    await this.db.client.dayLog.update({
      where: { profileId_day: { profileId, day: dayToDate(day) } },
      data: { itemsDone },
    });
  }

  /** Items reached and complete days of each profile between two days, both included. */
  async pointsBetween(
    profileIds: string[],
    from: Day,
    to: Day,
  ): Promise<Map<string, { itemsDone: number; completeDays: number }>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.$queryRaw<
      { profile_id: string; items_done: bigint; complete_days: bigint }[]
    >`
      SELECT profile_id,
             coalesce(sum(items_done), 0) AS items_done,
             count(*) FILTER (WHERE complete) AS complete_days
        FROM day_log
       WHERE profile_id = ANY(${profileIds}::uuid[])
         AND day BETWEEN ${dayToDate(from)} AND ${dayToDate(to)}
       GROUP BY profile_id`;
    return new Map(
      rows.map((r) => [
        r.profile_id,
        { itemsDone: Number(r.items_done), completeDays: Number(r.complete_days) },
      ]),
    );
  }

  /** Days first written at or after `since`, with their marks: a rejected link's data. */
  /** Deletes the days written since then and their marks; returns those days. */
  async deleteCreatedSince(profileId: string, since: Date): Promise<Day[]> {
    await this.db.client.markEvent.deleteMany({ where: { profileId, createdAt: { gte: since } } });
    const rows = await this.db.client.dayLog.findMany({
      where: { profileId, createdAt: { gte: since } },
      select: { day: true },
      orderBy: { day: 'asc' },
    });
    await this.db.client.dayLog.deleteMany({ where: { profileId, createdAt: { gte: since } } });
    return rows.map((r) => dateToDay(r.day));
  }

  async eraseAll(profileId: string): Promise<{ days: number; marks: number }> {
    const marks = await this.db.client.markEvent.deleteMany({ where: { profileId } });
    const days = await this.db.client.dayLog.deleteMany({ where: { profileId } });
    return { days: days.count, marks: marks.count };
  }

  async hasAny(profileId: string): Promise<boolean> {
    return (await this.db.client.dayLog.count({ where: { profileId }, take: 1 })) > 0;
  }

  /** The written days between two days (both included): whether complete, and any mark. */
  async range(
    profileId: string,
    from: Day,
    to: Day,
  ): Promise<{ day: Day; complete: boolean; marked: boolean }[]> {
    const rows = await this.db.client.dayLog.findMany({
      where: { profileId, day: { gte: dayToDate(from), lte: dayToDate(to) } },
      select: { day: true, complete: true, marks: true },
      orderBy: { day: 'asc' },
    });
    return rows.map((r) => ({
      day: dateToDay(r.day),
      complete: r.complete,
      marked: isMarked(r.marks as Marks),
    }));
  }

  /** Every day of the profile, oldest first: the history progress rebuilds from. */
  async allDays(profileId: string): Promise<DayLogRecord[]> {
    const rows = await this.db.client.dayLog.findMany({
      where: { profileId },
      orderBy: { day: 'asc' },
    });
    return rows.map((r) => ({
      day: dateToDay(r.day),
      programVersionId: r.programVersionId,
      ruleVersionId: r.ruleVersionId,
      marks: r.marks as Marks,
      complete: r.complete,
      itemsDone: r.itemsDone,
    }));
  }

  async firstDay(profileId: string): Promise<Day | null> {
    const row = await this.db.client.dayLog.findFirst({
      where: { profileId },
      orderBy: { day: 'asc' },
      select: { day: true },
    });
    return row ? dateToDay(row.day) : null;
  }
}
