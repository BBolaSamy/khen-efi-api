import { Injectable, OnModuleInit } from '@nestjs/common';
import { PeopleService } from '../../identity';
import { SacramentRecorded, SacramentsService } from '../../notebook';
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
    private readonly people: PeopleService,
    private readonly sacraments: SacramentsService,
    private readonly events: CoreEventsService,
    private readonly outbox: Outbox,
  ) {}

  onModuleInit(): void {
    this.outbox.on(
      SacramentRecorded,
      'integration.sacrament-to-church-admin',
      async ({ tenantId, payload }) => {
        if (payload.source !== 'self' || !tenantId) return;
        const personRef = await this.people.personRefOf(payload.profile_id);
        if (!personRef) return; // not a Church Admin person (a development profile)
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
    const profileId = await this.people.profileIdOf(tenantId, personRef);
    if (!profileId) throw new CoreError('person_not_synced');
    return this.sacraments.recordFromChurchAdmin(tenantId, profileId, dates);
  }
}
