import { Injectable, OnModuleInit } from '@nestjs/common';
import { CORE_REF_PREFIX, IdentityService } from '../../identity';
import { SacramentRecorded, NotebookService } from '../../notebook';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { CoreEventsService } from './core-events.service';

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

  /** PUT .../people/{ref}/sacraments: returns how many dates were new. */
  async fromChurchAdmin(
    tenantId: string,
    personRef: string,
    dates: { kind: 'confession' | 'communion'; date: string }[],
  ): Promise<number> {
    const profileId = await this.identity.profileIdOf(tenantId, personRef);
    if (!profileId) throw new CoreError('person_not_synced');
    return this.notebook.recordSacramentsFromChurchAdmin(tenantId, profileId, dates);
  }
}
