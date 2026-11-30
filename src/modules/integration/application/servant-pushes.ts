import { Injectable, OnModuleInit } from '@nestjs/common';
import { EditRequested, LinkRequested, IdentityService } from '../../identity';
import { NotificationsService, PushRequested } from '../../notifications';
import { SupervisionService } from '../../supervision';
import { SystemWork } from '../../../platform/database/system-work';
import { CairoCron } from '../../../platform/jobs/cairo-cron';
import { JobRunner } from '../../../platform/jobs/job-runner';
import { Outbox } from '../../../platform/outbox/outbox';
import { pushCodeFor } from '../domain/push-codes';
import { WebhookRepository } from '../infra/webhook.repository';
import { CoreEventsService } from './core-events.service';

export const SERVANT_DIGEST = 'servant-digest';
/** At most one link-request push per cohort in this time (S-061). */
const LINK_REQUEST_QUIET_MS = 60 * 60_000;

/**
 * Pushes for servants and the priest go through Church Admin's coreEvents function, as
 * `push.send` (design section 12): the Sunday digest, new link requests, and the notifications
 * of a servant's own notebook. Names of makhdoumeen never appear in a push text.
 */
@Injectable()
export class ServantPushes implements OnModuleInit {
  constructor(
    private readonly system: SystemWork,
    private readonly jobs: JobRunner,
    private readonly outbox: Outbox,
    private readonly events: CoreEventsService,
    private readonly deliveries: WebhookRepository,
    private readonly supervision: SupervisionService,
    private readonly identity: IdentityService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.outbox.on(
      LinkRequested,
      'integration.link-request-push',
      async ({ tenantId, payload }) => {
        if (tenantId) await this.linkRequested(tenantId, payload.profile_ids);
      },
    );
    this.outbox.on(
      EditRequested,
      'integration.edit-request-push',
      async ({ tenantId, payload }) => {
        if (tenantId) await this.editRequested(tenantId, payload.profile_id);
      },
    );
    this.outbox.on(PushRequested, 'integration.servant-own-push', async ({ tenantId, payload }) => {
      if (tenantId) await this.ownNotebook(tenantId, payload.profile_id, payload.inbox_item_id);
    });
  }

  @CairoCron('0 12 * * 0', SERVANT_DIGEST)
  async onSchedule(): Promise<void> {
    await this.jobs.run(SERVANT_DIGEST, async () => {
      await this.sundayDigest(new Date());
    });
  }

  /**
   * Sunday 12:00: each servant gets one digest of how many in his classes need encouragement,
   * and how many are past 30 days without communion or confession (design section 8).
   */
  async sundayDigest(now: Date): Promise<number> {
    let sent = 0;
    for (const tenantId of await this.system.tenantIds()) {
      sent += await this.system.forTenant(tenantId, async () => {
        const counts = await this.supervision.digestCounts(now);
        const uids = await this.identity.churchAdminUids([...counts.keys()]);
        let n = 0;
        for (const [profileId, { encouragement: count, sacraments }] of counts) {
          const uid = uids.get(profileId);
          if (!uid || (count === 0 && sacraments === 0)) continue;
          // Placeholder texts (assumption 123); names never appear in a push.
          const lines = [
            ...(count > 0 ? [`${count} في فصولك محتاجين تشجيع`] : []),
            ...(sacraments > 0
              ? [`${sacraments} عدّى عليهم أكتر من 30 يوم من غير تناول أو اعتراف`]
              : []),
          ];
          await this.events.send(tenantId, 'push.send', {
            recipients: { uids: [uid] },
            title: 'متابعة الفصل',
            body: lines.join('، '),
            code: 'coreFollowUp',
            params: { count, ...(sacraments > 0 ? { sacraments_count: sacraments } : {}) },
          });
          n += 1;
        }
        return n;
      });
    }
    return sent;
  }

  /** A new request waits: the servants of each cohort concerned, at most once an hour. */
  private async linkRequested(tenantId: string, profileIds: string[], now = new Date()) {
    for (const cohortId of await this.supervision.cohortsOfProfiles(profileIds)) {
      const since = new Date(now.getTime() - LINK_REQUEST_QUIET_MS);
      if (await this.deliveries.recentPush('coreLinkRequest', cohortId, since)) continue;
      const uids = [
        ...(
          await this.identity.churchAdminUids(await this.supervision.servantsOf(cohortId))
        ).values(),
      ];
      if (uids.length === 0) continue;
      await this.events.send(tenantId, 'push.send', {
        recipients: { uids },
        title: 'طلبات ربط',
        body: 'فيه طلب ربط جديد في فصلك',
        code: 'coreLinkRequest',
        params: { cohort_id: cohortId },
      });
    }
  }

  /** A person asked to change their data (S-083): the servants of their classes, hourly at most. */
  private async editRequested(tenantId: string, profileId: string, now = new Date()) {
    for (const cohortId of await this.supervision.cohortsOfProfiles([profileId])) {
      const since = new Date(now.getTime() - LINK_REQUEST_QUIET_MS);
      if (await this.deliveries.recentPush('coreEditRequest', cohortId, since)) continue;
      const uids = [
        ...(
          await this.identity.churchAdminUids(await this.supervision.servantsOf(cohortId))
        ).values(),
      ];
      if (uids.length === 0) continue;
      await this.events.send(tenantId, 'push.send', {
        recipients: { uids },
        title: 'تعديل بيانات',
        body: 'فيه طلب تعديل بيانات جديد في فصلك',
        code: 'coreEditRequest',
        params: { cohort_id: cohortId },
      });
    }
  }

  /** A servant's own notebook (level, medal, rule changed) reaches him in Church Admin. */
  private async ownNotebook(tenantId: string, profileId: string, inboxItemId: string) {
    const uid = (await this.identity.churchAdminUids([profileId])).get(profileId);
    if (!uid) return;
    const item = await this.notifications.item(inboxItemId);
    if (!item) return;
    await this.events.send(tenantId, 'push.send', {
      recipients: { uids: [uid] },
      title: item.title,
      body: item.body,
      code: pushCodeFor(item.kind),
      params: { profile_id: profileId, inbox_item_id: inboxItemId },
    });
  }
}
