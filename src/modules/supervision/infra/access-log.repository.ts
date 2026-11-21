import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface AccessEntry {
  tenantId: string;
  profileId: string;
  readerProfileId: string;
  readerAccountId: string;
  /** summary, day, cohort_summary, rule, rule_change, level_change ... */
  what: string;
  detail?: string;
}

/** access_log: append-only (a trigger refuses update and delete). */
@Injectable()
export class AccessLogRepository {
  constructor(private readonly db: Db) {}

  async record(entries: AccessEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.db.client.accessLog.createMany({ data: entries });
  }

  /** The last time each reader looked at this profile. */
  async lastViews(profileId: string): Promise<Map<string, Date>> {
    const rows = await this.db.client.accessLog.groupBy({
      by: ['readerProfileId'],
      where: { profileId },
      _max: { at: true },
    });
    return new Map(rows.map((r) => [r.readerProfileId, r._max.at!]));
  }
}
