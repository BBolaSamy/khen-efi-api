import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { Kind, Preference } from '../domain/kinds';

/** notification_pref: one profile at a time under RLS. */
@Injectable()
export class PrefRepository {
  constructor(private readonly db: Db) {}

  async stored(profileId: string): Promise<Preference[]> {
    const rows = await this.db.client.notificationPref.findMany({ where: { profileId } });
    return rows.map((r) => ({ kind: r.kind as Kind, enabled: r.enabled, time: r.time }));
  }

  async save(tenantId: string, profileId: string, prefs: Preference[]): Promise<void> {
    for (const p of prefs) {
      await this.db.client.notificationPref.upsert({
        where: { profileId_kind: { profileId, kind: p.kind } },
        update: { enabled: p.enabled, time: p.time },
        create: { tenantId, profileId, kind: p.kind, enabled: p.enabled, time: p.time },
      });
    }
  }

  async eraseAll(profileId: string): Promise<number> {
    return (await this.db.client.notificationPref.deleteMany({ where: { profileId } })).count;
  }
}
