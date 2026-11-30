import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { dateToDay, Day, dayToDate } from '../../../platform/time/day';
import type { SummaryDay } from '../domain/encouragement';

/** daily_summary: derived, per profile and day. Written by the outbox handlers (system mode). */
@Injectable()
export class DailySummaryRepository {
  constructor(private readonly db: Db) {}

  /**
   * A mark was accepted: the day is marked (some item above 0, as the notebook says) and
   * complete or not, as the mark left it.
   */
  async marked(
    tenantId: string,
    profileId: string,
    day: Day,
    complete: boolean,
    marked: boolean,
  ): Promise<void> {
    await this.db.client.dailySummary.upsert({
      where: { profileId_day: { profileId, day: dayToDate(day) } },
      update: { marked, complete, updatedAt: new Date() },
      create: { tenantId, profileId, day: dayToDate(day), marked, complete },
    });
  }

  /** Those days lost their marks (a rejected link's): neither marked nor complete. */
  async unmark(profileId: string, days: Day[]): Promise<void> {
    if (days.length === 0) return;
    await this.db.client.dailySummary.updateMany({
      where: { profileId, day: { in: days.map(dayToDate) } },
      data: { marked: false, complete: false, updatedAt: new Date() },
    });
  }

  /** The nightly close settled the day. */
  async closed(tenantId: string, profileId: string, day: Day, complete: boolean): Promise<void> {
    await this.db.client.dailySummary.upsert({
      where: { profileId_day: { profileId, day: dayToDate(day) } },
      update: { closed: true, complete, updatedAt: new Date() },
      create: { tenantId, profileId, day: dayToDate(day), closed: true, complete },
    });
  }

  /** Every row of these profiles from `from` on, in one query. */
  async since(profileIds: string[], from: Day): Promise<Map<string, SummaryDay[]>> {
    const out = new Map<string, SummaryDay[]>(profileIds.map((id) => [id, []]));
    if (profileIds.length === 0) return out;
    const rows = await this.db.client.dailySummary.findMany({
      where: { profileId: { in: profileIds }, day: { gte: dayToDate(from) } },
    });
    for (const r of rows) {
      out.get(r.profileId)?.push({
        day: dateToDay(r.day),
        marked: r.marked,
        complete: r.complete,
        closed: r.closed,
      });
    }
    return out;
  }

  async eraseAll(profileId: string): Promise<number> {
    return (await this.db.client.dailySummary.deleteMany({ where: { profileId } })).count;
  }
}
