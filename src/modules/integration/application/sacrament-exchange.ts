import { Injectable, OnModuleInit } from '@nestjs/common';
import { CORE_REF_PREFIX, IdentityService } from '../../identity';
import { SacramentRecorded, NotebookService } from '../../notebook';
import { Outbox } from '../../../platform/outbox/outbox';
import { PendingRepository } from '../infra/pending.repository';
import { TENANT_NAME } from '../domain/church';
import { CoreEventsService } from './core-events.service';

type SacramentDate = { kind: 'confession' | 'communion'; date: string };

/**
 * Confession and communion dates both ways (design section 12, S-060). Dates from Church
 * Admin are kept with the source `church_admin`; dates the owner records in the app are
 * sent to Church Admin. A date never goes back where it came from.
 */
@Injectable()
export class SacramentExchange implements OnModuleInit {
  constructor(
    private readonly identity: IdentityService,
    private readonly notebook: NotebookService,
    private readonly events: CoreEventsService,
    private readonly outbox: Outbox,
    private readonly pending: PendingRepository,
  ) {}

  onModuleInit(): void {
    this.outbox.on(
      SacramentRecorded,
      'integration.sacrament-to-church-admin',
      async ({ tenantId, payload }) => {
        if (payload.source !== 'self' || !tenantId) return;
        const personRef = await this.identity.personRefOf(payload.profile_id);
        // Not a Church Admin person: a development profile, or one written in the app (core:),
        // about which nothing is sent to Church Admin (design section 7).
        if (!personRef || personRef.startsWith(CORE_REF_PREFIX)) return;
        await this.events.send(tenantId, 'sacrament.recorded', {
          person_ref: personRef,
          kind: payload.kind,
          date: payload.date,
        });
      },
    );
  }

  /**
   * PUT .../people/{ref}/sacraments: how many dates were new. For a person the Core does not
   * hold yet, the dates are kept (merged with any already waiting) and recorded when the
   * person arrives (S-087): `waiting` is true and nothing is added now.
   */
  async fromChurchAdmin(
    tenantId: string,
    personRef: string,
    dates: SacramentDate[],
    now = new Date(),
  ): Promise<{ added: number; waiting: boolean }> {
    const profileId = await this.identity.profileIdOf(tenantId, personRef);
    if (profileId) {
      return {
        added: await this.notebook.recordSacramentsFromChurchAdmin(tenantId, profileId, dates),
        waiting: false,
      };
    }
    // The first thing Church Admin sends may be these dates: the church must exist to keep them.
    await this.identity.ensureTenant(tenantId, TENANT_NAME);
    const held = await this.pending.find(tenantId, 'sacraments', personRef);
    const before = (held?.body as { sacraments?: SacramentDate[] } | null)?.sacraments ?? [];
    const merged = [...before];
    for (const d of dates) {
      if (!merged.some((m) => m.kind === d.kind && m.date === d.date)) merged.push(d);
    }
    await this.pending.keep({
      tenantId,
      kind: 'sacraments',
      ref: personRef,
      waitsKind: 'person',
      waitsRef: personRef,
      body: { sacraments: merged },
      updatedAt: now,
    });
    return { added: 0, waiting: true };
  }

  /** The dates kept for a person who has just arrived. */
  async applyWaiting(tenantId: string, personRef: string, profileId: string): Promise<void> {
    const held = await this.pending.find(tenantId, 'sacraments', personRef);
    if (!held) return;
    const dates = (held.body as { sacraments?: SacramentDate[] } | null)?.sacraments ?? [];
    await this.notebook.recordSacramentsFromChurchAdmin(tenantId, profileId, dates);
    await this.pending.drop(tenantId, 'sacraments', personRef);
  }
}
