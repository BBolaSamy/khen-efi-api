import { Injectable, OnModuleInit } from '@nestjs/common';
import { CORE_REF_PREFIX, IdentityService } from '../../identity';
import { LevelUp, MedalAwarded } from '../../progress';
import { ClientApps } from '../../../platform/auth/client-apps';
import { Outbox } from '../../../platform/outbox/outbox';
import { CoreEventsService } from './core-events.service';

/**
 * Events for external projects (S-079): a client app that asked for `level.up` or
 * `medal.awarded` receives it with the same envelope, signature and retries as Church
 * Admin. The data is the person_ref and the event, nothing else personal.
 */
@Injectable()
export class ExternalEvents implements OnModuleInit {
  constructor(
    private readonly outbox: Outbox,
    private readonly clientApps: ClientApps,
    private readonly identity: IdentityService,
    private readonly events: CoreEventsService,
  ) {}

  onModuleInit(): void {
    this.outbox.on(LevelUp, 'integration.external-level-up', async ({ tenantId, payload }) => {
      await this.fanOut(tenantId, 'level.up', payload.profile_id, {
        level: payload.level,
        part: payload.part,
      });
    });
    this.outbox.on(MedalAwarded, 'integration.external-medal', async ({ tenantId, payload }) => {
      await this.fanOut(tenantId, 'medal.awarded', payload.profile_id, {
        medal_key: payload.medal_key,
        awarded_on: payload.awarded_on,
      });
    });
  }

  private async fanOut(
    tenantId: string | null,
    type: string,
    profileId: string,
    facts: Record<string, string | number>,
  ): Promise<void> {
    if (!tenantId) return;
    const targets = await this.clientApps.subscribedTo(type);
    if (targets.length === 0) return;
    const personRef = await this.identity.personRefOf(profileId);
    // Only people synced from Church Admin: not a development profile, nor one written in the
    // app (core:), which no other project can know (church-admin-events.md).
    if (!personRef || personRef.startsWith(CORE_REF_PREFIX)) return;
    for (const app of targets) {
      await this.events.send(
        tenantId,
        type,
        { person_ref: personRef, ...facts },
        new Date(),
        app.key,
      );
    }
  }
}
