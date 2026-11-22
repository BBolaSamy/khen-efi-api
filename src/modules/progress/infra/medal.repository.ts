import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { dateToDay, Day, dayToDate } from '../../../platform/time/day';
import type { MedalCondition, MedalDefinition } from '../domain/medals';

export interface Award {
  key: string;
  awardedOn: Day;
}

/** medal_def (reference data) and medal_award (one profile at a time under RLS). */
@Injectable()
export class MedalRepository {
  constructor(private readonly db: Db) {}

  /** Reference data, seeded by migrations: read once per process (S-077). */
  private defs?: Promise<MedalDefinition[]>;

  definitions(): Promise<MedalDefinition[]> {
    this.defs ??= this.loadDefinitions();
    return this.defs;
  }

  private async loadDefinitions(): Promise<MedalDefinition[]> {
    const rows = await this.db.client.medalDef.findMany({ orderBy: { sortOrder: 'asc' } });
    return rows.map((r) => ({
      key: r.key,
      category: r.category,
      grade: r.grade as MedalDefinition['grade'],
      condition: r.condition as unknown as MedalCondition,
      sortOrder: r.sortOrder,
    }));
  }

  /** How many medals each profile holds (one query). */
  async countMany(profileIds: string[]): Promise<Map<string, number>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.medalAward.groupBy({
      by: ['profileId'],
      where: { profileId: { in: profileIds } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.profileId, r._count._all]));
  }

  async awards(profileId: string): Promise<Award[]> {
    const rows = await this.db.client.medalAward.findMany({
      where: { profileId },
      orderBy: { awardedOn: 'asc' },
    });
    return rows.map((r) => ({ key: r.medalKey, awardedOn: dateToDay(r.awardedOn) }));
  }

  /** Awards a medal; false when the profile already held it (a retried handler). */
  async award(tenantId: string, profileId: string, key: string, on: Day): Promise<boolean> {
    const inserted = await this.db.client.$executeRaw`
      INSERT INTO medal_award (tenant_id, profile_id, medal_key, awarded_on)
      VALUES (${tenantId}::uuid, ${profileId}::uuid, ${key}, ${dayToDate(on)}::date)
      ON CONFLICT (profile_id, medal_key) DO NOTHING`;
    return inserted === 1;
  }
}
