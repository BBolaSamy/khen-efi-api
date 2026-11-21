import { Injectable } from '@nestjs/common';
import { PeopleService, PersonRecord } from '../../identity';
import { ProgramsService } from '../../programs';
import { isNewer, stageForStudyYear } from '../domain/sync';
import { SyncStateRepository } from '../infra/sync-state.repository';

/** The church a tenant row stands for, until Church Admin sends its real name. */
const TENANT_NAME = 'الكنيسة';

export interface SyncResult {
  /** False when the record was not newer than the last one accepted: nothing changed. */
  applied: boolean;
}

export interface PersonSyncResult extends SyncResult {
  state: 'active' | 'archived' | null;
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
    private readonly programs: ProgramsService,
    private readonly syncState: SyncStateRepository,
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
    return { applied: true, state: result.archived ? 'archived' : 'active' };
  }
}
