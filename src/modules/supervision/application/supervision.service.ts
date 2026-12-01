import { FollowUpService } from './follow-up.service';
import { ServantAccess } from './servant-access';
import { Injectable } from '@nestjs/common';
import { IdentityService } from '../../identity';
import { Action, Grant, mayFollow, Permission, PRIEST_PERMISSIONS } from '../domain/follow';
import { AccessLogRepository } from '../infra/access-log.repository';
import { CohortFields, SupervisionRepository } from '../infra/supervision.repository';

export type CohortKind = CohortFields['kind'];

export interface CohortRecord {
  ref: string;
  name: string;
  kind: CohortKind;
  parentRef: string | null;
  studyYear: number | null;
  deleted: boolean;
}

/** A servant's assignment on a cohort, limited to boys, girls or one study year. */
export interface ServantAssignment {
  followerProfileId: string;
  cohortId: string;
  gender: 'male' | 'female' | null;
  studyYear: number | null;
  permissions: Permission[];
}

/** Who calls from Church Admin: his profile, his church, and the priest's role. */
export interface ChurchAdminCaller {
  profileId: string;
  tenantId: string;
  priest: boolean;
}

/**
 * Cohorts, memberships and who follows whom (design section 9). Written by the sync only
 * (system mode); the follow-up screens (S-056, S-057) ask mayFollow before every read.
 */
@Injectable()
export class SupervisionService {
  constructor(
    private readonly repo: SupervisionRepository,
    private readonly identity: IdentityService,
    private readonly followUp: FollowUpService,
    private readonly access: ServantAccess,
    private readonly accessLog: AccessLogRepository,
  ) {}

  /** The dashboard (S-102): the names of the active cohorts each profile is a member of. */
  async cohortNamesOf(profileIds: string[]): Promise<Map<string, string[]>> {
    const memberships = await this.repo.membershipsOf(profileIds);
    const ids = [...new Set([...memberships.values()].flat())];
    const names = new Map((await this.repo.cohorts(ids)).map((c) => [c.id, c.name]));
    return new Map(
      [...memberships].map(([profileId, cohortIds]) => [
        profileId,
        cohortIds.flatMap((id) => (names.has(id) ? [names.get(id)!] : [])),
      ]),
    );
  }

  /**
   * The dashboard's admin read these people (S-102): one access_log row each, in the same
   * transaction as the read (design section 9).
   */
  logAdminReads(
    reader: { tenantId: string; profileId: string | null; accountId: string },
    profileIds: string[],
    what: string,
  ): Promise<void> {
    return this.accessLog.record(
      profileIds.map((profileId) => ({
        tenantId: reader.tenantId,
        profileId,
        readerProfileId: reader.profileId,
        readerAccountId: reader.accountId,
        what,
      })),
    );
  }

  /** The dashboard (S-101): how many active cohorts the church has (system mode). */
  activeCohortCount(tenantId: string): Promise<number> {
    return this.repo.activeCohortCount(tenantId);
  }

  /**
   * Runs as system work for the church of the servant (or priest) behind a Church Admin
   * session, with his profile and whether he holds the priest's role. 403 for anyone else.
   * For modules with Church Admin routes of their own (the library, S-082).
   */
  async asChurchAdmin<T>(
    accountId: string,
    reason: string,
    fn: (who: ChurchAdminCaller) => Promise<T>,
  ): Promise<T> {
    return this.access.run(accountId, reason, (servant) =>
      fn({
        profileId: servant.profileId,
        tenantId: servant.tenantId,
        priest: servant.grants.some((g) => g.scope === 'tenant'),
      }),
    );
  }

  // For integration's servant pushes (S-061): who to tell, and about whom.

  cohortsOfProfiles(...args: Parameters<FollowUpService['cohortsOfProfiles']>) {
    return this.followUp.cohortsOfProfiles(...args);
  }

  servantsOf(...args: Parameters<FollowUpService['servantsOf']>) {
    return this.followUp.servantsOf(...args);
  }

  encouragementCounts(...args: Parameters<FollowUpService['encouragementCounts']>) {
    return this.followUp.encouragementCounts(...args);
  }

  digestCounts(...args: Parameters<FollowUpService['digestCounts']>) {
    return this.followUp.digestCounts(...args);
  }

  /** Creates or updates a cohort. A deleted one is archived and stops granting anything. */
  async upsertCohort(tenantId: string, cohort: CohortRecord): Promise<string> {
    return this.repo.upsertCohort(tenantId, cohort.ref, {
      name: cohort.name.trim(),
      kind: cohort.kind,
      parentRef: cohort.parentRef,
      studyYear: cohort.studyYear,
      state: cohort.deleted ? 'archived' : 'active',
    });
  }

  async cohortIdOf(tenantId: string, ref: string): Promise<string | null> {
    return this.repo.activeCohortId(tenantId, ref);
  }

  /** The study year of the cohort, or of the nearest service above it that has one. */
  async studyYearOf(cohortId: string): Promise<number | null> {
    const lineage = await this.repo.lineage(cohortId);
    return lineage.find((c) => c.studyYear !== null)?.studyYear ?? null;
  }

  /**
   * The services a servant's assignments sit in: the service above each assigned cohort, or
   * the services under it. Null for the priest: every service of the church.
   */
  async servicesServedBy(profileId: string): Promise<string[] | null> {
    const grants = await this.repo.grantsOf(profileId);
    if (grants.some((g) => g.scope === 'tenant')) return null;
    const out = new Set<string>();
    for (const g of grants) {
      if (!g.cohortId) continue;
      const above = (await this.repo.lineage(g.cohortId)).find((c) => c.kind === 'service');
      if (above) out.add(above.id);
      for (const c of await this.repo.cohorts(await this.repo.subtree(g.cohortId))) {
        if (c.kind === 'service') out.add(c.id);
      }
    }
    return [...out];
  }

  /** The memberships of the cohort and of every active cohort under it. */
  async membershipsUnder(cohortId: string): Promise<{ profileId: string; cohortId: string }[]> {
    return this.repo.memberships(await this.repo.subtree(cohortId));
  }

  /**
   * The service each profile belongs to through its classes: the nearest cohort of kind
   * service above (or at) each membership (S-070). One query plus one per distinct cohort.
   */
  async servicesOf(profileIds: string[]): Promise<Map<string, string[]>> {
    const memberships = await this.repo.membershipsOf(profileIds);
    const serviceOf = new Map<string, string | null>();
    const out = new Map<string, string[]>();
    for (const [profileId, cohorts] of memberships) {
      const services = new Set<string>();
      for (const cohortId of cohorts) {
        if (!serviceOf.has(cohortId)) {
          const lineage = await this.repo.lineage(cohortId);
          serviceOf.set(cohortId, lineage.find((c) => c.kind === 'service')?.id ?? null);
        }
        const service = serviceOf.get(cohortId);
        if (service) services.add(service);
      }
      out.set(profileId, [...services]);
    }
    return out;
  }

  /** The services of the church (cohorts of kind service), for the admin table (S-072). */
  async services(): Promise<{ id: string; ref: string; name: string }[]> {
    return (await this.repo.cohorts('all'))
      .filter((c) => c.kind === 'service')
      .map((c) => ({ id: c.id, ref: c.ref, name: c.name }));
  }

  async setMembership(
    tenantId: string,
    assignmentRef: string,
    cohortId: string,
    profileId: string,
  ): Promise<void> {
    await this.repo.setMembership(tenantId, assignmentRef, cohortId, profileId);
  }

  async setServantAssignment(
    tenantId: string,
    assignmentRef: string,
    a: ServantAssignment,
  ): Promise<void> {
    await this.repo.setSupervision(tenantId, assignmentRef, {
      profileId: a.followerProfileId,
      scope: 'cohort',
      cohortId: a.cohortId,
      gender: a.gender,
      studyYear: a.studyYear,
      permissions: [...new Set(a.permissions)],
    });
  }

  /** The priest's role: view and set the rule of every servant and makhdoum of the church. */
  async setPriest(
    tenantId: string,
    assignmentRef: string,
    followerProfileId: string,
  ): Promise<void> {
    await this.repo.setSupervision(tenantId, assignmentRef, {
      profileId: followerProfileId,
      scope: 'tenant',
      cohortId: null,
      gender: null,
      studyYear: null,
      permissions: [...PRIEST_PERMISSIONS],
    });
  }

  /** Removing an assignment removes its permission at once. */
  async removeAssignment(tenantId: string, assignmentRef: string): Promise<void> {
    await this.repo.removeAssignment(tenantId, assignmentRef);
  }

  /** May this follower do this on the target's notebook? Reads every profile: system mode. */
  async mayFollow(
    tenantId: string,
    followerProfileId: string,
    targetProfileId: string,
    action: Action,
  ): Promise<boolean> {
    const rows = await this.repo.grantsOf(followerProfileId);
    if (rows.length === 0) return false;
    const grants: Grant[] = await Promise.all(
      rows.map(async (r) => ({
        scope: r.scope,
        cohortIds: new Set(r.cohortId ? await this.repo.subtree(r.cohortId) : []),
        gender: r.gender,
        studyYear: r.studyYear,
        permissions: r.permissions,
      })),
    );
    const facts = (await this.identity.personFacts(tenantId, [targetProfileId])).get(
      targetProfileId,
    );
    if (!facts) return false;
    return mayFollow(
      grants,
      {
        gender: facts.gender,
        studyYear: facts.studyYear,
        memberOf: await this.repo.memberOf(targetProfileId),
        servesIn: await this.repo.servesIn(targetProfileId),
      },
      action,
    );
  }
}
