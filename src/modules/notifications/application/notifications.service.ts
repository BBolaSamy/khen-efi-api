import { Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { FEATURE_GATE, FeatureGate } from '../../../platform/ports/feature-gate';
import { NOTIFICATION_TEXTS, NotificationTexts } from '../../../platform/ports/notification-texts';
import { effectiveItemReminders, ItemPref, ItemReminder } from '../domain/item-reminders';
import { CoreError } from '../../../platform/errors/core-error';
import { PayloadOf } from '../../../platform/outbox/event';
import { Outbox } from '../../../platform/outbox/outbox';
import { NotificationRequested } from '../../../platform/ports/notification-request';
import { IdentityService } from '../../identity';

type NotificationRequest = PayloadOf<typeof NotificationRequested>;
import { effectivePrefs, isKind, Kind, KINDS, Preference, featureOfKind } from '../domain/kinds';
import { pushFor } from '../domain/push';
import { PushRequested } from '../events';
import type { InboxRecord } from '../domain/inbox';
import { InboxRepository } from '../infra/inbox.repository';
import { PrefRepository } from '../infra/pref.repository';
import { PushSender } from './push-sender';

export interface NotifyInput {
  tenantId: string;
  profileId: string;
  kind: Kind;
  title: string;
  body: string;
  data?: Record<string, string>;
  /** One notification per key and profile: a repeat writes and sends nothing. */
  dedupeKey?: string;
}

export const INBOX_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Notifications are addressed to a profile. Each is written to the inbox first; its push
 * leaves after the commit (an outbox event), so a lost push never loses the notification.
 */
@Injectable()
export class NotificationsService implements OnModuleInit {
  constructor(
    private readonly inbox: InboxRepository,
    private readonly prefs: PrefRepository,
    private readonly push: PushSender,
    private readonly outbox: Outbox,
    private readonly moduleRef: ModuleRef,
    private readonly identity: IdentityService,
  ) {}

  private gate?: FeatureGate | null;

  /**
   * The profiles of this page that an account opens. A profile nobody opens yet (a person
   * synced from Church Admin before any link) has no app to read a notification in, so none
   * is written for it (assumption 193; design section 13).
   */
  async addressable(profileIds: string[]): Promise<Set<string>> {
    return this.identity.openedProfiles(profileIds);
  }

  /** A kind whose feature is off for the profile is not sent (design section 10). */
  private async featureAllows(tenantId: string, profileId: string, kind: string): Promise<boolean> {
    const feature = featureOfKind(kind);
    if (!feature) return true;
    if (this.gate === undefined) {
      try {
        this.gate = this.moduleRef.get<FeatureGate>(FEATURE_GATE, { strict: false });
      } catch {
        this.gate = null;
      }
    }
    return this.gate ? this.gate.isOn({ profileId, tenantId }, feature) : true;
  }

  /**
   * Delivers a written notification: the preference's hour, grouping with the day's earlier
   * one, then the inbox and the push (after the commit).
   */
  async deliver(tenantId: string, p: NotificationRequest): Promise<void> {
    if (!isKind(p.kind)) return;
    // A timed kind waits for the hour the profile chose.
    if (p.at_hour && (await this.timeOf(p.profile_id, p.kind)) !== p.at_hour) return;
    if (!(await this.addressable([p.profile_id])).has(p.profile_id)) return;
    if (p.dedupe_key && p.group_body) {
      const grouped = await this.group(p.profile_id, p.dedupe_key, p.group_body, p.data);
      if (grouped) return;
    }
    await this.notify({
      tenantId,
      profileId: p.profile_id,
      kind: p.kind,
      title: p.title,
      body: p.body,
      data: p.data,
      dedupeKey: p.dedupe_key ?? undefined,
    });
  }

  onModuleInit(): void {
    this.outbox.on(NotificationRequested, 'notifications.deliver', async (event) => {
      if (event.tenantId) await this.deliver(event.tenantId, event.payload);
    });
    this.outbox.on(PushRequested, 'notifications.push', async (event) => {
      const item = await this.inbox.find(event.payload.inbox_item_id);
      if (!item) return;
      await this.push.sendToProfile(
        item.profileId,
        pushFor(item.profileId, item.kind, item.title, item.body, {
          ...item.data,
          inbox_item_id: item.id,
        }),
      );
    });
  }

  /** Writes the inbox item and asks for its push; null when the kind is off or it was sent already. */
  async notify(input: NotifyInput): Promise<InboxRecord | null> {
    if (!(await this.featureAllows(input.tenantId, input.profileId, input.kind))) return null;
    if (!(await this.isEnabled(input.profileId, input.kind))) return null;
    const item = await this.inbox.add({
      tenantId: input.tenantId,
      profileId: input.profileId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      data: input.data ?? {},
      dedupeKey: input.dedupeKey ?? null,
    });
    if (!item) return null;
    await this.outbox.publish(PushRequested, {
      profile_id: input.profileId,
      inbox_item_id: item.id,
    });
    return item;
  }

  /**
   * Several notifications of one group (the medals of a day) stay one inbox item: the text
   * becomes the group's, list values in data are joined. No second push. False when the
   * group has no item yet.
   */
  private async group(
    profileId: string,
    dedupeKey: string,
    groupBody: string,
    data: Record<string, string>,
  ): Promise<boolean> {
    const existing = await this.inbox.findByDedupeKey(profileId, dedupeKey);
    if (!existing) return false;
    const merged = { ...existing.data };
    let count = 0;
    for (const [key, value] of Object.entries(data)) {
      const values = [...new Set([...(merged[key]?.split(',') ?? []), ...value.split(',')])].filter(
        Boolean,
      );
      merged[key] = values.join(',');
      count = Math.max(count, values.length);
    }
    // "{count}" in the group's text is how many values the group now holds.
    await this.inbox.update(existing.id, groupBody.replace('{count}', String(count)), merged);
    return true;
  }

  async isEnabled(profileId: string, kind: Kind): Promise<boolean> {
    const prefs = effectivePrefs(await this.prefs.stored(profileId));
    return prefs.find((p) => p.kind === kind)?.enabled ?? true;
  }

  /** The time a profile wants a timed kind ("HH:00" Cairo). */
  async timeOf(profileId: string, kind: Kind): Promise<string | null> {
    const prefs = effectivePrefs(await this.prefs.stored(profileId));
    return prefs.find((p) => p.kind === kind)?.time ?? null;
  }

  /** One inbox item, for relaying its push elsewhere (system mode). */
  async item(id: string): Promise<{ kind: string; title: string; body: string } | null> {
    const r = await this.inbox.find(id);
    return r && { kind: r.kind, title: r.title, body: r.body };
  }

  async page(
    profileId: string,
    limit: number,
    cursor: string | null,
  ): Promise<{ items: InboxRecord[]; nextCursor: string | null; unreadCount: number }> {
    // A cursor is a next_cursor the inbox gave: an item id. Anything else is a bad parameter.
    if (cursor !== null && !UUID.test(cursor)) {
      throw new CoreError('validation_failed', 'Unknown cursor', {
        fields: [{ field: 'cursor', problems: ['cursor must be a next_cursor value'] }],
      });
    }
    const items = await this.inbox.page(profileId, limit + 1, cursor);
    const more = items.length > limit;
    const shown = items.slice(0, limit);
    return {
      items: shown,
      nextCursor: more ? (shown[shown.length - 1]?.id ?? null) : null,
      unreadCount: await this.inbox.unreadCount(profileId),
    };
  }

  async markRead(profileId: string, itemId: string, now = new Date()): Promise<InboxRecord> {
    const item = await this.inbox.markRead(profileId, itemId, now);
    if (!item) throw new CoreError('not_found', 'Unknown inbox item');
    return item;
  }

  async preferences(profileId: string): Promise<Preference[]> {
    return effectivePrefs(await this.prefs.stored(profileId));
  }

  /** The stage's items and default times (NOTIFICATION_TEXTS, provided by programs). */
  private texts(): NotificationTexts {
    return this.moduleRef.get<NotificationTexts>(NOTIFICATION_TEXTS, { strict: false });
  }

  /** Each item of the profile's stage with its reminder: on or off, and when. */
  async itemReminders(profileId: string): Promise<ItemReminder[]> {
    const items = (await this.texts().reminderTimes(profileId)).map((i) => ({
      key: i.key,
      defaultTime: i.time,
    }));
    const prefs =
      (await this.prefs.itemPrefs([profileId])).get(profileId) ?? new Map<string, ItemPref>();
    return effectiveItemReminders(items, prefs);
  }

  /** Only the items sent change. A null time goes back to the stage's time. */
  async setItemReminders(
    tenantId: string,
    profileId: string,
    changes: { key: string; enabled: boolean; time?: string | null }[],
  ): Promise<ItemReminder[]> {
    const offered = new Set((await this.texts().reminderTimes(profileId)).map((i) => i.key));
    const problems = changes
      .filter((c) => !offered.has(c.key))
      .map((c) => `${c.key} is not an item of the profile's stage`);
    if (problems.length > 0) {
      throw new CoreError('validation_failed', 'Some reminders are invalid', {
        fields: [{ field: 'items', problems }],
      });
    }
    const stored =
      (await this.prefs.itemPrefs([profileId])).get(profileId) ?? new Map<string, ItemPref>();
    await this.prefs.saveItems(
      tenantId,
      profileId,
      changes.map((c) => ({
        key: c.key,
        enabled: c.enabled,
        time: c.time === undefined ? (stored.get(c.key)?.time ?? null) : c.time,
      })),
    );
    return this.itemReminders(profileId);
  }

  async setPreferences(
    tenantId: string,
    profileId: string,
    changes: { kind: string; enabled: boolean; time?: string | null }[],
  ): Promise<Preference[]> {
    const problems = changes.flatMap((c) => {
      if (!isKind(c.kind)) return [`${c.kind} is not a kind of notification`];
      if (c.time !== undefined && c.time !== null && KINDS[c.kind].time === null) {
        return [`${c.kind} has no time`];
      }
      return [];
    });
    if (problems.length > 0) {
      throw new CoreError('validation_failed', 'Some preferences are invalid', {
        fields: [{ field: 'items', problems }],
      });
    }
    const current = effectivePrefs(await this.prefs.stored(profileId));
    const merged = changes.map((c) => {
      const before = current.find((p) => p.kind === c.kind)!;
      return {
        kind: c.kind as Kind,
        enabled: c.enabled,
        time: KINDS[c.kind as Kind].time === null ? null : (c.time ?? before.time),
      };
    });
    await this.prefs.save(tenantId, profileId, merged);
    return this.preferences(profileId);
  }
}
