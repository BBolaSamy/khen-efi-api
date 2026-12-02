import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  CORE_REF_PREFIX,
  EditDecided,
  IdentityService,
  LinkRejected,
  ProfileLinked,
  ProfileUnlinked,
} from '../../identity';
import { Outbox } from '../../../platform/outbox/outbox';
import { CoreEventsService } from './core-events.service';

/**
 * integration listens to profile.linked and tells Church Admin (design section 5, "Who
 * listens to what"; section 12, Part A step 6: `coreEvents` marks the person "activated").
 * When a servant rejects the only link of a profile, or the profile's data is deleted (every
 * link goes), the person is no longer activated.
 * Only the person_ref travels: no name, no account. A profile written in the app (S-080,
 * person_ref `core:…`) has no Church Admin record, so nothing is sent for it. An approved
 * edit request of a Church Admin person is sent as `person.update_requested` (S-083).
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
      if (!tenantId || !payload.person_ref || payload.person_ref.startsWith(CORE_REF_PREFIX))
        return;
      await this.events.send(tenantId, 'person.linked', { person_ref: payload.person_ref });
    });

    this.outbox.on(LinkRejected, 'integration.person-unlinked', async ({ tenantId, payload }) => {
      await this.unlinked(tenantId, payload.profile_id);
    });
    // Deleting the profile's data removes every link (S-075): no longer activated either.
    this.outbox.on(
      ProfileUnlinked,
      'integration.person-unlinked-data',
      async ({ tenantId, payload }) => {
        await this.unlinked(tenantId, payload.profile_id);
      },
    );

    // S-083: an approved edit of a Church Admin person is Church Admin's to make; its sync
    // then brings the change back. The values travel because Church Admin owns them.
    // S-109: with the Church Admin uid of the servant who approved it (null when that user is
    // no longer active in the Core), so Church Admin records who made the change.
    this.outbox.on(EditDecided, 'integration.person-edit', async ({ tenantId, payload }) => {
      if (!tenantId || payload.applied_in !== 'church_admin') return;
      const approved = await this.identity.approvedEditForChurchAdmin(payload.request_id);
      if (!approved) return;
      const approver = approved.decidedBy;
      const approvedByUid = approver
        ? ((await this.identity.churchAdminUids([approver])).get(approver) ?? null)
        : null;
      await this.events.send(tenantId, 'person.update_requested', {
        person_ref: approved.personRef,
        request_id: payload.request_id,
        approved_by_uid: approvedByUid,
        changes: approved.changes,
      });
    });
  }

  /** person.unlinked when no account opens the profile any more. */
  private async unlinked(tenantId: string | null, profileId: string): Promise<void> {
    if (!tenantId) return;
    const personRef = await this.identity.personRefOf(profileId);
    // Not a Church Admin person: a development profile or one written in the app.
    if (!personRef || personRef.startsWith(CORE_REF_PREFIX)) return;
    const [facts] = await this.identity.memberFacts([profileId]);
    if (facts?.linked) return; // another account still opens the profile
    await this.events.send(tenantId, 'person.unlinked', { person_ref: personRef });
  }
}
