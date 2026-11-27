import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { ItemPref } from '../domain/item-reminders';
import { ITEM_PREFIX } from '../domain/item-reminders';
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

  /** What these profiles chose for one kind; a profile that chose nothing is left out. */
  async kindPrefs(profileIds: string[], kind: Kind): Promise<Map<string, Preference>> {
    const rows = await this.db.client.notificationPref.findMany({
      where: { profileId: { in: profileIds }, kind },
    });
    return new Map(
      rows.map((r) => [r.profileId, { kind: r.kind as Kind, enabled: r.enabled, time: r.time }]),
    );
  }

  /** The item reminder choices of these profiles, by profile and item key. */
  async itemPrefs(profileIds: string[]): Promise<Map<string, Map<string, ItemPref>>> {
    const rows = await this.db.client.notificationPref.findMany({
      where: { profileId: { in: profileIds }, kind: { startsWith: ITEM_PREFIX } },
    });
    const byProfile = new Map<string, Map<string, ItemPref>>();
    for (const r of rows) {
      const prefs = byProfile.get(r.profileId) ?? new Map<string, ItemPref>();
      prefs.set(r.kind.slice(ITEM_PREFIX.length), { enabled: r.enabled, time: r.time });
      byProfile.set(r.profileId, prefs);
    }
    return byProfile;
  }

  async saveItems(
    tenantId: string,
    profileId: string,
    items: { key: string; enabled: boolean; time: string | null }[],
  ): Promise<void> {
    for (const i of items) {
      const kind = `${ITEM_PREFIX}${i.key}`;
      await this.db.client.notificationPref.upsert({
        where: { profileId_kind: { profileId, kind } },
        update: { enabled: i.enabled, time: i.time },
        create: { tenantId, profileId, kind, enabled: i.enabled, time: i.time },
      });
    }
  }

  async eraseAll(profileId: string): Promise<number> {
    return (await this.db.client.notificationPref.deleteMany({ where: { profileId } })).count;
  }
}
