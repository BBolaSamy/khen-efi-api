import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemWork } from '../../../platform/database/system-work';
import { CairoCron } from '../../../platform/jobs/cairo-cron';
import { JobRunner } from '../../../platform/jobs/job-runner';
import { OPEN_ITEMS, OpenItemsSource } from '../../../platform/ports/item-reminders';
import { NOTIFICATION_TEXTS, NotificationTexts } from '../../../platform/ports/notification-texts';
import { cairoHour, cairoToday } from '../../../platform/time/day';
import { dueItems, ItemPref } from '../domain/item-reminders';
import { PrefRepository } from '../infra/pref.repository';
import { NotificationsService } from './notifications.service';

export const ITEM_REMINDERS = 'item-reminders';
/** Profiles per transaction: each due one costs a few queries (text, inbox, push request). */
const BATCH = 200;

/**
 * Reminders for the items of the rule, by push (design section 13, as changed on 26
 * November 2026: nothing is scheduled on the device). Every hour: for each profile, the items
 * of today's rule still below their target whose reminder is due now, in one notification.
 * The server knows what is done, so a finished item is never reminded. A profile nobody
 * opens is not reminded (assumption 193).
 */
@Injectable()
export class ItemReminders {
  constructor(
    private readonly system: SystemWork,
    private readonly jobs: JobRunner,
    private readonly prefs: PrefRepository,
    private readonly notifications: NotificationsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  @CairoCron('0 * * * *', ITEM_REMINDERS)
  async onSchedule(): Promise<void> {
    await this.jobs.run(ITEM_REMINDERS, async () => {
      await this.remind(new Date());
    });
  }

  /** Sends the reminders due at this hour. Returns how many notifications were asked. */
  async remind(now: Date): Promise<number> {
    const day = cairoToday(now);
    const hour = cairoHour(now);
    const source = this.moduleRef.get<OpenItemsSource>(OPEN_ITEMS, { strict: false });
    const texts = this.moduleRef.get<NotificationTexts>(NOTIFICATION_TEXTS, { strict: false });
    let asked = 0;
    for (const tenantId of await this.system.tenantIds()) {
      let after: string | null = null;
      for (;;) {
        const page = await this.system.forTenant(tenantId, async () => {
          const profiles = await source.openItems(day, after, BATCH);
          const opened = await this.notifications.addressable(
            profiles.filter((p) => p.items.length > 0).map((p) => p.profileId),
          );
          const withOpen = profiles.filter((p) => opened.has(p.profileId)).map((p) => p.profileId);
          const prefs =
            withOpen.length > 0
              ? await this.prefs.itemPrefs(withOpen)
              : new Map<string, Map<string, ItemPref>>();
          for (const { profileId, items } of profiles) {
            if (!opened.has(profileId)) continue;
            const due = dueItems(items, prefs.get(profileId) ?? new Map<string, ItemPref>(), hour);
            if (due.length === 0) continue;
            const text = await texts.compose(profileId, 'item_reminder');
            await this.notifications.deliver(tenantId, {
              profile_id: profileId,
              kind: 'item_reminder',
              ...text,
              data: { items: due.join(','), day },
              dedupe_key: `item_reminder:${day}:${hour}`,
              group_body: null,
              at_hour: null,
            });
            asked++;
          }
          return profiles;
        });
        if (page.length < BATCH) break;
        after = page[page.length - 1]?.profileId ?? after;
      }
    }
    return asked;
  }
}
