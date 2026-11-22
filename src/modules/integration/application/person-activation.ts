import { Injectable, OnModuleInit } from '@nestjs/common';
import { IdentityService, LinkRejected, ProfileLinked } from '../../identity';
import { Outbox } from '../../../platform/outbox/outbox';
import { CoreEventsService } from './core-events.service';

/**
 * integration listens to profile.linked and tells Church Admin (design section 5, "Who
 * listens to what"; section 12, Part A step 6: `coreEvents` marks the person "activated").
 * When a servant rejects the only link of a profile, the person is no longer activated.
 * Only the person_ref travels: no name, no account.
 */
@Injectable()
export class PersonActivation implements OnModuleInit {
  constructor(
    private readonly identity: IdentityService,
    private readonly events: CoreEventsService,
    private readonly outbox: Outbox,
  ) {}

  onModuleInit(): void {
    this.outbox.on(ProfileLinked, 'integration.person-linked', async ({ tenantId, payload }) => {
      if (!tenantId || !payload.person_ref) return;
      await this.events.send(tenantId, 'person.linked', { person_ref: payload.person_ref });
    });

    this.outbox.on(LinkRejected, 'integration.person-unlinked', async ({ tenantId, payload }) => {
      if (!tenantId) return;
      const personRef = await this.identity.personRefOf(payload.profile_id);
      if (!personRef) return; // not a Church Admin person (a development profile)
      const [facts] = await this.identity.memberFacts([payload.profile_id]);
      if (facts?.linked) return; // another account still opens the profile
      await this.events.send(tenantId, 'person.unlinked', { person_ref: personRef });
    });
  }
}
