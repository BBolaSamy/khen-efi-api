import { Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { defineEvent } from '../../../platform/outbox/event';
import { Outbox } from '../../../platform/outbox/outbox';
import { NOTIFICATION_TEXTS, NotificationTexts } from '../../../platform/ports/notification-texts';
import { IdentityService } from '../../identity';
import { NotificationsService } from './notifications.service';

/*
 * Events other modules emit (progress/events.ts, identity/events.ts, supervision/events.ts).
 * notifications depends on identity only, so it declares the fields it reads here.
 */
const LevelUpNotice = defineEvent<'level.up', { profile_id: string; level: number; part: number }>(
  'level.up',
);
const MedalAwardedNotice = defineEvent<
  'medal.awarded',
  { profile_id: string; medal_key: string; awarded_on: string }
>('medal.awarded');
const EncouragementNotice = defineEvent<
  'encouragement.requested',
  { profile_id: string; op_id: string; text: string | null; servant_name: string }
>('encouragement.requested');
const EditDecidedNotice = defineEvent<
  'edit.decided',
  { request_id: string; profile_id: string; state: 'approved' | 'rejected' }
>('edit.decided');
const ProfileLinkedNotice = defineEvent<
  'profile.linked',
  { profile_id: string; account_id: string }
>('profile.linked');

/**
 * notifications listens to level.up, medal.awarded and profile.linked (design section 5,
 * "Who listens to what"), and to a servant's encouragement (section 6, scenario 3). The text
 * comes from the profile's stage templates through the NOTIFICATION_TEXTS port. Each runs
 * after the commit and is retried on failure, never inside the mark.
 */
@Injectable()
export class EventNotices implements OnModuleInit {
  constructor(
    private readonly outbox: Outbox,
    private readonly notifications: NotificationsService,
    private readonly identity: IdentityService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private texts(): NotificationTexts {
    return this.moduleRef.get<NotificationTexts>(NOTIFICATION_TEXTS, { strict: false });
  }

  onModuleInit(): void {
    this.outbox.on(LevelUpNotice, 'notifications.level-up', async ({ tenantId, payload }) => {
      if (!tenantId) return;
      const text = await this.texts().compose(payload.profile_id, 'level_up', {
        level: payload.level,
        part: payload.part,
      });
      await this.notifications.deliver(tenantId, {
        profile_id: payload.profile_id,
        kind: 'level_up',
        ...text,
        data: { level: String(payload.level), part: String(payload.part) },
        dedupe_key: `level_up:${payload.level}-${payload.part}`,
        group_body: null,
        at_hour: null,
      });
    });

    // The medals of one day become one notification: the first is sent, the next ones
    // change its text to the group's and add their key.
    this.outbox.on(MedalAwardedNotice, 'notifications.medal', async ({ tenantId, payload }) => {
      if (!tenantId) return;
      const text = await this.texts().compose(payload.profile_id, 'medal');
      const group = await this.texts().compose(payload.profile_id, 'medals');
      await this.notifications.deliver(tenantId, {
        profile_id: payload.profile_id,
        kind: 'medal',
        ...text,
        data: { medal_keys: payload.medal_key },
        dedupe_key: `medals:${payload.awarded_on}`,
        group_body: group.body,
        at_hour: null,
      });
    });

    // A servant's encouragement: his words or the stage's template, signed with his name.
    this.outbox.on(
      EncouragementNotice,
      'notifications.encouragement',
      async ({ tenantId, payload }) => {
        if (!tenantId) return;
        const firstName = await this.identity.firstName(payload.profile_id);
        const base = payload.text
          ? { title: firstName, body: `${firstName}، ${payload.text.trim()}` }
          : await this.texts().compose(payload.profile_id, 'encouragement');
        await this.notifications.deliver(tenantId, {
          profile_id: payload.profile_id,
          kind: 'encouragement',
          title: base.title,
          body: `${base.body} — ${payload.servant_name}`,
          // Not `from`: FCM reserves it and refuses the whole push.
          data: { servant_name: payload.servant_name },
          dedupe_key: `encouragement:${payload.op_id}`,
          group_body: null,
          at_hour: null,
        });
      },
    );

    // The servant decided an edit request (S-083): the person is told either way.
    this.outbox.on(EditDecidedNotice, 'notifications.edit', async ({ tenantId, payload }) => {
      if (!tenantId) return;
      // One generic text either way (owner): the app shows the decision.
      const text = await this.texts().compose(payload.profile_id, 'edit_decided');
      await this.notifications.deliver(tenantId, {
        profile_id: payload.profile_id,
        kind: 'edit_request',
        ...text,
        data: { request_id: payload.request_id, state: payload.state },
        dedupe_key: `edit_request:${payload.request_id}`,
        group_body: null,
        at_hour: null,
      });
    });

    this.outbox.on(ProfileLinkedNotice, 'notifications.link', async ({ tenantId, payload }) => {
      if (!tenantId) return;
      const text = await this.texts().compose(payload.profile_id, 'link');
      await this.notifications.deliver(tenantId, {
        profile_id: payload.profile_id,
        kind: 'link',
        ...text,
        data: {},
        // One per account that opens the profile: a second parent's link tells the first.
        dedupe_key: `link:${payload.profile_id}:${payload.account_id}`,
        group_body: null,
        at_hour: null,
      });
    });
  }
}
