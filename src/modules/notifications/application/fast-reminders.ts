import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemWork } from '../../../platform/database/system-work';
import { CairoCron } from '../../../platform/jobs/cairo-cron';
import { JobRunner } from '../../../platform/jobs/job-runner';
import { NOTIFICATION_TEXTS, NotificationTexts } from '../../../platform/ports/notification-texts';
import { cairoHour, cairoToday } from '../../../platform/time/day';
import { fastReminderOn } from '../domain/fast-reminders';
import { KINDS } from '../domain/kinds';
import { PrefRepository } from '../infra/pref.repository';
import { NotificationsService } from './notifications.service';

export const FAST_REMINDERS = 'fast-reminders';
const BATCH = 200;

/**
 * «تذكيرات الصوم» (S-084): on a Wednesday or Friday fast, the eve of each big fast and the
 * stations of Great Lent, one push at the hour the profile chose (07:00 by default). The
 * Coptic calendar is calculated on the server (platform/time/coptic.ts). Every hour: nothing
 * to do on a day without a reminder; otherwise only the profiles whose hour it is. A profile
 * nobody opens is not reminded (assumption 193).
 */
@Injectable()
export class FastReminders {
  constructor(
    private readonly system: SystemWork,
    private readonly jobs: JobRunner,
    private readonly prefs: PrefRepository,
    private readonly notifications: NotificationsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  @CairoCron('0 * * * *', FAST_REMINDERS)
  async onSchedule(): Promise<void> {
    await this.jobs.run(FAST_REMINDERS, async () => {
      await this.remind(new Date());
    });
  }

  /** Sends the reminders due at this hour. Returns how many notifications were asked. */
  async remind(now: Date): Promise<number> {
    const day = cairoToday(now);
    const reminder = fastReminderOn(day);
    if (!reminder) return 0;
    const hour = cairoHour(now);
    const texts = this.moduleRef.get<NotificationTexts>(NOTIFICATION_TEXTS, { strict: false });
    let asked = 0;
    for (const tenantId of await this.system.tenantIds()) {
      let after: string | null = null;
      for (;;) {
        const ids: string[] = await this.system.forTenant(tenantId, async () => {
          const page = await texts.enrolledProfileIds(after, BATCH);
          const opened = await this.notifications.addressable(page);
          const chosen = await this.prefs.kindPrefs(page, 'fast_reminder');
          for (const profileId of page) {
            if (!opened.has(profileId)) continue;
            const pref = chosen.get(profileId);
            if (pref && !pref.enabled) continue;
            if ((pref?.time ?? KINDS.fast_reminder.time) !== hour) continue;
            const text = await texts.compose(profileId, reminder.template, reminder.params);
            await this.notifications.deliver(tenantId, {
              profile_id: profileId,
              kind: 'fast_reminder',
              ...text,
              data: { day, ...reminder.data },
              dedupe_key: `fast_reminder:${day}`,
              group_body: null,
              at_hour: null,
            });
            asked++;
          }
          return page;
        });
        if (ids.length < BATCH) break;
        after = ids[ids.length - 1] ?? after;
      }
    }
    return asked;
  }
}
