import { Injectable, OnModuleInit } from '@nestjs/common';
import { defineEvent } from '../../../platform/outbox/event';
import { Outbox } from '../../../platform/outbox/outbox';
import { ProgramsService } from './programs.service';

/*
 * Subscriptions to events other modules emit (progress/events.ts, identity/events.ts).
 * programs cannot import progress, so it declares only the fields it reads.
 */
const LevelUpNotice = defineEvent<'level.up', { profile_id: string; level: number; part: number }>(
  'level.up',
);
const MedalAwardedNotice = defineEvent<
  'medal.awarded',
  { profile_id: string; medal_key: string; awarded_on: string }
>('medal.awarded');
/** supervision's `encouragement.requested` (supervision/events.ts), declared here. */
const EncouragementNotice = defineEvent<
  'encouragement.requested',
  { profile_id: string; op_id: string; text: string | null; servant_name: string }
>('encouragement.requested');

const ProfileLinkedNotice = defineEvent<
  'profile.linked',
  { profile_id: string; account_id: string }
>('profile.linked');

/**
 * Notifications for a new level, a new medal and a link (design section 13), written from
 * the stage's templates. They run after the commit, retried on failure, never in the mark.
 */
@Injectable()
export class ProgressNotifications implements OnModuleInit {
  constructor(
    private readonly outbox: Outbox,
    private readonly programs: ProgramsService,
  ) {}

  onModuleInit(): void {
    this.outbox.on(LevelUpNotice, 'programs.notify-level', async ({ payload }) => {
      await this.programs.requestNotification({
        profileId: payload.profile_id,
        kind: 'level_up',
        template: 'level_up',
        params: { level: payload.level, part: payload.part },
        data: { level: String(payload.level), part: String(payload.part) },
        dedupeKey: `level_up:${payload.level}-${payload.part}`,
      });
    });

    // The medals of one day become one notification: the first is sent, the next ones
    // change its text to the group's and add their key.
    this.outbox.on(MedalAwardedNotice, 'programs.notify-medal', async ({ payload }) => {
      await this.programs.requestNotification({
        profileId: payload.profile_id,
        kind: 'medal',
        template: 'medal',
        data: { medal_keys: payload.medal_key },
        dedupeKey: `medals:${payload.awarded_on}`,
        groupTemplate: 'medals',
      });
    });

    // A servant's encouragement: his words or the stage's template, signed with his name.
    this.outbox.on(EncouragementNotice, 'programs.notify-encouragement', async ({ payload }) => {
      await this.programs.requestEncouragement({
        profileId: payload.profile_id,
        opId: payload.op_id,
        text: payload.text,
        servantName: payload.servant_name,
      });
    });

    this.outbox.on(ProfileLinkedNotice, 'programs.notify-link', async ({ payload }) => {
      await this.programs.requestNotification({
        profileId: payload.profile_id,
        kind: 'link',
        template: 'link',
        // One per account that opens the profile: a second parent's link tells the first.
        dedupeKey: `link:${payload.profile_id}:${payload.account_id}`,
      });
    });
  }
}
