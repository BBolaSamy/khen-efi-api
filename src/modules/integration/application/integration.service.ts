import { SacramentExchange } from './sacrament-exchange';
import { Injectable } from '@nestjs/common';
import { PersonRecord, IdentityService, stageForStudyYear } from '../../identity';
import { ProgramsService } from '../../programs';
import { CohortRecord, Permission, SupervisionService } from '../../supervision';
import { CoreError } from '../../../platform/errors/core-error';
import { isNewer } from '../domain/sync';
import { PendingRepository } from '../infra/pending.repository';
import { SyncStateRepository } from '../infra/sync-state.repository';

/** The church a tenant row stands for, until Church Admin sends its real name. */
import { TENANT_NAME } from '../domain/church';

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
  /** Church Admin's admin permission (S-072). */
  admin?: boolean;
}

/**
 * A person's place in Church Admin: a makhdoum's membership in a cohort, a servant's
 * assignment on a cohort (limited to boys, girls or a study year), or the priest's role.
 */
export interface AssignmentRecord {
  ref: string;
  kind: 'membership' | 'servant' | 'priest';
  personRef: string;
  cohortRef: string | null;
  gender: 'male' | 'female' | null;
  studyYear: number | null;
  permissions: Permission[];
  deleted: boolean;
}

export type AssignmentState = 'active' | 'removed' | 'waiting_for_person' | 'waiting_for_cohort';

export interface AssignmentSyncResult {
  applied: boolean;
  state: AssignmentState | null;
}

export interface CohortSyncResult {
  applied: boolean;
  state: 'active' | 'archived' | null;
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
    private readonly identity: IdentityService,
    private readonly programs: ProgramsService,
    private readonly supervision: SupervisionService,
    private readonly syncState: SyncStateRepository,
    private readonly pending: PendingRepository,
    private readonly sacraments: SacramentExchange,
  ) {}

  async syncPerson(
    tenantId: string,
    person: PersonRecord,
    updatedAt: Date,
  ): Promise<PersonSyncResult> {
    await this.identity.ensureTenant(tenantId, TENANT_NAME);
    const last = await this.syncState.lastAccepted(tenantId, 'person', person.personRef);
    if (!isNewer(updatedAt, last)) return { applied: false, state: null };

    const result = await this.identity.upsertPerson(tenantId, person);
    // A new person starts on his study year's stage; a membership may change it (S-052).
    const stage = stageForStudyYear(person.studyYear);
    if (result.created && stage) {
      await this.programs.enroll({ profileId: result.profileId, tenantId }, stage);
    }
    await this.syncState.accept(tenantId, 'person', person.personRef, updatedAt, person.deleted);
    await this.applyWaitingFor(tenantId, person.personRef, result.profileId);
    return { applied: true, state: result.archived ? 'archived' : 'active' };
  }

  async syncUser(tenantId: string, user: UserRecord, updatedAt: Date): Promise<UserSyncResult> {
    await this.identity.ensureTenant(tenantId, TENANT_NAME);
    const last = await this.syncState.lastAccepted(tenantId, 'user', user.uid);
    if (!isNewer(updatedAt, last)) return { applied: false, state: null };
    await this.syncState.accept(tenantId, 'user', user.uid, updatedAt);

    if (user.state !== 'approved') {
      await this.pending.drop(tenantId, 'user', user.uid);
      await this.identity.disableUser(user.uid);
      return { applied: true, state: 'disabled' };
    }
    const profileId = await this.identity.profileIdOf(tenantId, user.personRef);
    if (!profileId) {
      await this.pending.keep({
        tenantId,
        kind: 'user',
        ref: user.uid,
        waitsKind: 'person',
        waitsRef: user.personRef,
        body: { person_ref: user.personRef, state: user.state, admin: user.admin ?? false },
        updatedAt,
      });
      return { applied: true, state: 'waiting_for_person' };
    }
    await this.provisionServant(tenantId, user.uid, profileId, user.admin ?? false);
    await this.pending.drop(tenantId, 'user', user.uid);
    return { applied: true, state: 'provisioned' };
  }

  async syncCohort(
    tenantId: string,
    cohort: CohortRecord,
    updatedAt: Date,
  ): Promise<CohortSyncResult> {
    await this.identity.ensureTenant(tenantId, TENANT_NAME);
    const last = await this.syncState.lastAccepted(tenantId, 'cohort', cohort.ref);
    if (!isNewer(updatedAt, last)) return { applied: false, state: null };
    const existing = await this.supervision.cohortIdOf(tenantId, cohort.ref);
    const yearBefore = existing ? await this.supervision.studyYearOf(existing) : null;
    await this.supervision.upsertCohort(tenantId, cohort);
    await this.syncState.accept(tenantId, 'cohort', cohort.ref, updatedAt, cohort.deleted);
    if (!cohort.deleted) {
      for (const row of await this.pending.waitingFor(tenantId, 'cohort', cohort.ref)) {
        await this.applyAssignment(tenantId, row.body as unknown as AssignmentBody, row.updatedAt);
      }
      await this.restageMembers(tenantId, cohort.ref, existing === null, yearBefore);
    }
    return { applied: true, state: cohort.deleted ? 'archived' : 'active' };
  }

  async syncAssignment(
    tenantId: string,
    assignment: AssignmentRecord,
    updatedAt: Date,
  ): Promise<AssignmentSyncResult> {
    if (assignment.kind !== 'priest' && !assignment.cohortRef && !assignment.deleted) {
      throw new CoreError('validation_failed', 'A membership or a servant needs a cohort', {
        fields: [{ field: 'cohort_ref', problems: ['cohort_ref is required for this kind'] }],
      });
    }
    await this.identity.ensureTenant(tenantId, TENANT_NAME);
    const last = await this.syncState.lastAccepted(tenantId, 'assignment', assignment.ref);
    if (!isNewer(updatedAt, last)) return { applied: false, state: null };
    await this.syncState.accept(
      tenantId,
      'assignment',
      assignment.ref,
      updatedAt,
      assignment.deleted,
    );
    const state = await this.applyAssignment(tenantId, toBody(assignment), updatedAt);
    return { applied: true, state };
  }

  /**
   * Applies an assignment, or keeps it pending until its person, then its cohort, arrive.
   * A makhdoum's membership also puts his profile on the stage of the cohort.
   */
  private async applyAssignment(
    tenantId: string,
    body: AssignmentBody,
    updatedAt: Date,
  ): Promise<AssignmentState> {
    const a = fromBody(body);
    if (a.deleted) {
      await this.supervision.removeAssignment(tenantId, a.ref);
      await this.pending.drop(tenantId, 'assignment', a.ref);
      return 'removed';
    }
    const wait = async (waitsKind: 'person' | 'cohort', waitsRef: string) => {
      // Until it applies, an older version of this assignment grants nothing.
      await this.supervision.removeAssignment(tenantId, a.ref);
      await this.pending.keep({
        tenantId,
        kind: 'assignment',
        ref: a.ref,
        waitsKind,
        waitsRef,
        body,
        updatedAt,
      });
      return waitsKind === 'person' ? 'waiting_for_person' : 'waiting_for_cohort';
    };
    const profileId = await this.identity.profileIdOf(tenantId, a.personRef);
    if (!profileId) return wait('person', a.personRef);

    if (a.kind === 'priest') {
      await this.supervision.setPriest(tenantId, a.ref, profileId);
    } else {
      const cohortId = await this.supervision.cohortIdOf(tenantId, a.cohortRef!);
      if (!cohortId) return wait('cohort', a.cohortRef!);
      if (a.kind === 'membership') {
        await this.supervision.setMembership(tenantId, a.ref, cohortId, profileId);
        await this.enrollInCohortStage(tenantId, profileId, cohortId);
      } else {
        await this.supervision.setServantAssignment(tenantId, a.ref, {
          followerProfileId: profileId,
          cohortId,
          gender: a.gender,
          studyYear: a.studyYear,
          permissions: a.permissions,
        });
      }
    }
    await this.pending.drop(tenantId, 'assignment', a.ref);
    return 'active';
  }

  /**
   * The study year of a cohort sets the stage of its members, and a class without one takes
   * its service's (church-admin-sync.md), whichever arrives first. When a cohort arrives, or
   * its study year as its members see it changes (its own, or its service's after a move),
   * every member under it is put on the stage of his class again.
   */
  private async restageMembers(
    tenantId: string,
    cohortRef: string,
    arrived: boolean,
    yearBefore: number | null,
  ): Promise<void> {
    const cohortId = await this.supervision.cohortIdOf(tenantId, cohortRef);
    if (!cohortId) return;
    if (!arrived && (await this.supervision.studyYearOf(cohortId)) === yearBefore) return;
    for (const m of await this.supervision.membershipsUnder(cohortId)) {
      await this.enrollInCohortStage(tenantId, m.profileId, m.cohortId);
    }
  }

  /** The membership sets the stage program; a servant's own notebook stays on "servant". */
  private async enrollInCohortStage(
    tenantId: string,
    profileId: string,
    cohortId: string,
  ): Promise<void> {
    const stage = stageForStudyYear(await this.supervision.studyYearOf(cohortId));
    if (!stage) return;
    if ((await this.programs.currentStage(profileId)) === 'servant') return;
    await this.programs.enroll({ profileId, tenantId }, stage);
  }

  /** Users and assignments that waited for this person. */
  private async applyWaitingFor(
    tenantId: string,
    personRef: string,
    profileId: string,
  ): Promise<void> {
    for (const row of await this.pending.waitingFor(tenantId, 'person', personRef)) {
      if (row.kind === 'user') {
        const admin = (row.body as { admin?: boolean } | null)?.admin ?? false;
        await this.provisionServant(tenantId, row.ref, profileId, admin);
        await this.pending.drop(tenantId, 'user', row.ref);
      } else if (row.kind === 'sacraments') {
        await this.sacraments.applyWaiting(tenantId, personRef, profileId);
      } else {
        await this.applyAssignment(tenantId, row.body as unknown as AssignmentBody, row.updatedAt);
      }
    }
  }

  /** The servant's own notebook follows the "servant" program (design section 7). */
  private async provisionServant(
    tenantId: string,
    uid: string,
    profileId: string,
    admin = false,
  ): Promise<void> {
    await this.identity.provisionUser({ tenantId, uid, profileId, admin });
    await this.programs.enroll({ profileId, tenantId }, 'servant');
  }
}

/** How an assignment is kept while it waits (pending_record.body). */
type AssignmentBody = {
  ref: string;
  kind: AssignmentRecord['kind'];
  person_ref: string;
  cohort_ref: string | null;
  gender: AssignmentRecord['gender'];
  study_year: number | null;
  permissions: Permission[];
  deleted: boolean;
};

function toBody(a: AssignmentRecord): AssignmentBody {
  return {
    ref: a.ref,
    kind: a.kind,
    person_ref: a.personRef,
    cohort_ref: a.cohortRef,
    gender: a.gender,
    study_year: a.studyYear,
    permissions: a.permissions,
    deleted: a.deleted,
  };
}

function fromBody(b: AssignmentBody): AssignmentRecord {
  return {
    ref: b.ref,
    kind: b.kind,
    personRef: b.person_ref,
    cohortRef: b.cohort_ref,
    gender: b.gender,
    studyYear: b.study_year,
    permissions: b.permissions,
    deleted: b.deleted,
  };
}
