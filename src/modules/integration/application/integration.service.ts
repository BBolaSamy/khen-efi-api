import { Injectable } from '@nestjs/common';
import { PeopleService, PersonRecord, ProvisioningService } from '../../identity';
import { ProgramsService } from '../../programs';
import { isNewer, stageForStudyYear } from '../domain/sync';
import { PendingRepository } from '../infra/pending.repository';
import { SyncStateRepository } from '../infra/sync-state.repository';

/** The church a tenant row stands for, until Church Admin sends its real name. */
const TENANT_NAME = 'الكنيسة';

export interface PersonSyncResult {
  /** False when the record was not newer than the last one accepted: nothing changed. */
  applied: boolean;
  state: 'active' | 'archived' | null;
}

export type UserState = 'approved' | 'pending' | 'disabled';

/** A Church Admin user as the sync sends it. The email is not kept. */
export interface UserRecord {
  uid: string;
  personRef: string;
  state: UserState;
}

export interface UserSyncResult {
  applied: boolean;
  /** provisioned: can sign in. waiting_for_person: kept until the person arrives. */
  state: 'provisioned' | 'waiting_for_person' | 'disabled' | null;
}

/**
 * Church Admin's backend talks to the Core through here (design section 12). Every call is a
 * PUT of the full record with its updated_at, so retries and late arrivals are harmless.
 * Runs inside the integration request, in system mode for the key's church.
 */
@Injectable()
export class IntegrationService {
  constructor(
    private readonly people: PeopleService,
    private readonly provisioning: ProvisioningService,
    private readonly programs: ProgramsService,
    private readonly syncState: SyncStateRepository,
    private readonly pending: PendingRepository,
  ) {}

  async syncPerson(
    tenantId: string,
    person: PersonRecord,
    updatedAt: Date,
  ): Promise<PersonSyncResult> {
    await this.people.ensureTenant(tenantId, TENANT_NAME);
    const last = await this.syncState.lastAccepted(tenantId, 'person', person.personRef);
    if (!isNewer(updatedAt, last)) return { applied: false, state: null };

    const result = await this.people.upsert(tenantId, person);
    // A new person starts on his study year's stage; a membership may change it (S-052).
    const stage = stageForStudyYear(person.studyYear);
    if (result.created && stage) {
      await this.programs.enroll({ profileId: result.profileId, tenantId }, stage);
    }
    await this.syncState.accept(tenantId, 'person', person.personRef, updatedAt);
    await this.applyWaitingFor(tenantId, person.personRef, result.profileId);
    return { applied: true, state: result.archived ? 'archived' : 'active' };
  }

  async syncUser(tenantId: string, user: UserRecord, updatedAt: Date): Promise<UserSyncResult> {
    await this.people.ensureTenant(tenantId, TENANT_NAME);
    const last = await this.syncState.lastAccepted(tenantId, 'user', user.uid);
    if (!isNewer(updatedAt, last)) return { applied: false, state: null };
    await this.syncState.accept(tenantId, 'user', user.uid, updatedAt);

    if (user.state !== 'approved') {
      await this.pending.drop(tenantId, 'user', user.uid);
      await this.provisioning.disable(user.uid);
      return { applied: true, state: 'disabled' };
    }
    const profileId = await this.people.profileIdOf(tenantId, user.personRef);
    if (!profileId) {
      await this.pending.keep({
        tenantId,
        kind: 'user',
        ref: user.uid,
        waitsKind: 'person',
        waitsRef: user.personRef,
        body: { person_ref: user.personRef, state: user.state },
        updatedAt,
      });
      return { applied: true, state: 'waiting_for_person' };
    }
    await this.provisionServant(tenantId, user.uid, profileId);
    await this.pending.drop(tenantId, 'user', user.uid);
    return { applied: true, state: 'provisioned' };
  }

  /** Users (and, from S-052, memberships) that waited for this person. */
  private async applyWaitingFor(
    tenantId: string,
    personRef: string,
    profileId: string,
  ): Promise<void> {
    for (const row of await this.pending.waitingFor(tenantId, 'person', personRef)) {
      if (row.kind === 'user') {
        await this.provisionServant(tenantId, row.ref, profileId);
        await this.pending.drop(tenantId, 'user', row.ref);
      }
    }
  }

  /** The servant's own notebook follows the "servant" program (design section 7). */
  private async provisionServant(tenantId: string, uid: string, profileId: string): Promise<void> {
    await this.provisioning.provision({ tenantId, uid, profileId });
    await this.programs.enroll({ profileId, tenantId }, 'servant');
  }
}
