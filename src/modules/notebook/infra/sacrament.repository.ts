import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { dateToDay, Day, dayToDate } from '../../../platform/time/day';
import type { SacramentKind } from '../domain/sacraments';

/** sacrament_event: dates only, one profile at a time under RLS. */
@Injectable()
export class SacramentRepository {
  constructor(private readonly db: Db) {}

  /** The latest date of one kind for several profiles, in one query (system mode). */
  async latestMany(profileIds: string[], kind: SacramentKind): Promise<Map<string, Day>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.sacramentEvent.groupBy({
      by: ['profileId'],
      where: { profileId: { in: profileIds }, kind },
      _max: { date: true },
    });
    return new Map(
      rows.flatMap((r) => (r._max.date ? [[r.profileId, dateToDay(r._max.date)] as const] : [])),
    );
  }

  async dates(profileId: string): Promise<{ kind: SacramentKind; date: Day }[]> {
    const rows = await this.db.client.sacramentEvent.findMany({
      where: { profileId },
      select: { kind: true, date: true },
    });
    return rows.map((r) => ({ kind: r.kind as SacramentKind, date: dateToDay(r.date) }));
  }

  /** Dates the owner recorded at or after `since`; Church Admin's own dates stay. */
  async deleteOwnSince(profileId: string, since: Date): Promise<number> {
    const { count } = await this.db.client.sacramentEvent.deleteMany({
      where: { profileId, source: 'self', createdAt: { gte: since } },
    });
    return count;
  }

  async eraseAll(profileId: string): Promise<number> {
    return (await this.db.client.sacramentEvent.deleteMany({ where: { profileId } })).count;
  }

  async hasAny(profileId: string): Promise<boolean> {
    return (await this.db.client.sacramentEvent.count({ where: { profileId }, take: 1 })) > 0;
  }

  async opIdUsed(profileId: string, opId: string): Promise<boolean> {
    return (await this.db.client.sacramentEvent.count({ where: { profileId, opId } })) > 0;
  }

  /** Adds a date; false when that kind and date were already recorded. */
  async add(input: {
    tenantId: string;
    profileId: string;
    kind: SacramentKind;
    date: Day;
    source: 'self' | 'church_admin';
    opId: string | null;
  }): Promise<boolean> {
    const inserted = await this.db.client.$executeRaw`
      INSERT INTO sacrament_event (tenant_id, profile_id, kind, date, source, op_id)
      VALUES (${input.tenantId}::uuid, ${input.profileId}::uuid, ${input.kind},
              ${dayToDate(input.date)}::date, ${input.source}, ${input.opId}::uuid)
      ON CONFLICT (profile_id, kind, date) DO NOTHING`;
    return inserted === 1;
  }
}
