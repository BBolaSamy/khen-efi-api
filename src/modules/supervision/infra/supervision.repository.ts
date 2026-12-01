import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { CohortRow } from '../domain/cohort';
import type { Permission } from '../domain/follow';

export interface CohortFields {
  name: string;
  kind: 'service' | 'class' | 'group';
  parentRef: string | null;
  studyYear: number | null;
  state: 'active' | 'archived';
}

export interface SupervisionFields {
  profileId: string;
  scope: 'cohort' | 'tenant';
  cohortId: string | null;
  gender: 'male' | 'female' | null;
  studyYear: number | null;
  permissions: Permission[];
}

export interface SupervisionRow extends SupervisionFields {
  assignmentRef: string;
}

/** cohort, cohort_member and supervision. */
@Injectable()
export class SupervisionRepository {
  constructor(private readonly db: Db) {}

  async upsertCohort(tenantId: string, externalRef: string, fields: CohortFields): Promise<string> {
    const row = await this.db.client.cohort.upsert({
      where: { tenantId_externalRef: { tenantId, externalRef } },
      update: fields,
      create: { tenantId, externalRef, ...fields },
      select: { id: true },
    });
    return row.id;
  }

  async activeCohortId(tenantId: string, externalRef: string): Promise<string | null> {
    const row = await this.db.client.cohort.findUnique({
      where: { tenantId_externalRef: { tenantId, externalRef } },
      select: { id: true, state: true },
    });
    return row?.state === 'active' ? row.id : null;
  }

  /** The cohort and its active ancestors, nearest first: [cohort, parent, grandparent...]. */
  async lineage(
    cohortId: string,
  ): Promise<{ id: string; studyYear: number | null; kind: string }[]> {
    return this.db.client.$queryRaw<{ id: string; studyYear: number | null; kind: string }[]>`
      WITH RECURSIVE up AS (
        SELECT id, tenant_id, parent_ref, study_year, kind, 0 AS depth FROM cohort WHERE id = ${cohortId}::uuid
        UNION ALL
        SELECT c.id, c.tenant_id, c.parent_ref, c.study_year, c.kind, up.depth + 1
          FROM cohort c JOIN up ON c.tenant_id = up.tenant_id AND c.external_ref = up.parent_ref
         WHERE c.state = 'active' AND up.depth < 10
      )
      SELECT id, study_year AS "studyYear", kind FROM up ORDER BY depth`;
  }

  /** The cohort and every active cohort under it. */
  async subtree(cohortId: string): Promise<string[]> {
    const rows = await this.db.client.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE down AS (
        SELECT id, tenant_id, external_ref, 0 AS depth FROM cohort
         WHERE id = ${cohortId}::uuid AND state = 'active'
        UNION ALL
        SELECT c.id, c.tenant_id, c.external_ref, down.depth + 1
          FROM cohort c JOIN down ON c.tenant_id = down.tenant_id AND c.parent_ref = down.external_ref
         WHERE c.state = 'active' AND down.depth < 10
      )
      SELECT id FROM down`;
    return rows.map((r) => r.id);
  }

  /** Removes whatever this assignment record had made: a membership or a supervision. */
  async removeAssignment(tenantId: string, assignmentRef: string): Promise<void> {
    await this.db.client.cohortMember.deleteMany({ where: { tenantId, assignmentRef } });
    await this.db.client.supervision.deleteMany({ where: { tenantId, assignmentRef } });
  }

  async setMembership(
    tenantId: string,
    assignmentRef: string,
    cohortId: string,
    profileId: string,
  ): Promise<void> {
    await this.db.client.supervision.deleteMany({ where: { tenantId, assignmentRef } });
    await this.db.client.cohortMember.upsert({
      where: { tenantId_assignmentRef: { tenantId, assignmentRef } },
      update: { cohortId, profileId },
      create: { tenantId, assignmentRef, cohortId, profileId },
    });
  }

  async setSupervision(
    tenantId: string,
    assignmentRef: string,
    fields: SupervisionFields,
  ): Promise<void> {
    await this.db.client.cohortMember.deleteMany({ where: { tenantId, assignmentRef } });
    await this.db.client.supervision.upsert({
      where: { tenantId_assignmentRef: { tenantId, assignmentRef } },
      update: fields,
      create: { tenantId, assignmentRef, ...fields },
    });
  }

  async grantsOf(profileId: string): Promise<SupervisionRow[]> {
    const rows = await this.db.client.supervision.findMany({
      where: { profileId },
      orderBy: { assignmentRef: 'asc' },
    });
    return rows.map((r) => ({
      assignmentRef: r.assignmentRef,
      profileId: r.profileId,
      scope: r.scope as SupervisionRow['scope'],
      cohortId: r.cohortId,
      gender: r.gender as SupervisionRow['gender'],
      studyYear: r.studyYear,
      permissions: r.permissions as Permission[],
    }));
  }

  async memberOf(profileId: string): Promise<string[]> {
    const rows = await this.db.client.cohortMember.findMany({
      where: { profileId },
      select: { cohortId: true },
    });
    return rows.map((r) => r.cohortId);
  }

  /** Cohorts the profile serves in: those of its cohort-scoped supervision rows. */
  /** Which of these profiles hold any assignment as servant or priest. */
  async withGrants(profileIds: string[]): Promise<Set<string>> {
    if (profileIds.length === 0) return new Set();
    const rows = await this.db.client.supervision.findMany({
      where: { profileId: { in: profileIds } },
      select: { profileId: true },
      distinct: ['profileId'],
    });
    return new Set(rows.map((r) => r.profileId));
  }

  async servesIn(profileId: string): Promise<string[]> {
    const rows = await this.db.client.supervision.findMany({
      where: { profileId, scope: 'cohort' },
      select: { cohortId: true },
    });
    return rows.flatMap((r) => (r.cohortId ? [r.cohortId] : []));
  }

  /** The dashboard (S-101): the church's active cohorts (services, classes, groups). */
  activeCohortCount(tenantId: string): Promise<number> {
    return this.db.client.cohort.count({ where: { tenantId, state: 'active' } });
  }

  async cohortExists(cohortId: string): Promise<boolean> {
    return (await this.db.client.cohort.count({ where: { id: cohortId, state: 'active' } })) > 0;
  }

  /** Profiles that are members of any of these cohorts. */
  async membersOf(cohortIds: string[]): Promise<string[]> {
    const rows = await this.db.client.cohortMember.findMany({
      where: { cohortId: { in: cohortIds } },
      select: { profileId: true },
      distinct: ['profileId'],
    });
    return rows.map((r) => r.profileId);
  }

  /** Each membership in these cohorts: who, and in which cohort. */
  async memberships(cohortIds: string[]): Promise<{ profileId: string; cohortId: string }[]> {
    if (cohortIds.length === 0) return [];
    return this.db.client.cohortMember.findMany({
      where: { cohortId: { in: cohortIds } },
      select: { profileId: true, cohortId: true },
      orderBy: [{ cohortId: 'asc' }, { profileId: 'asc' }],
    });
  }

  /** Cohorts these profiles are members of. */
  async cohortsOf(profileIds: string[]): Promise<string[]> {
    const rows = await this.db.client.cohortMember.findMany({
      where: { profileId: { in: profileIds } },
      select: { cohortId: true },
      distinct: ['cohortId'],
    });
    return rows.map((r) => r.cohortId);
  }

  /** For each profile, the cohorts it is a member of (one query). */
  async membershipsOf(profileIds: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>(profileIds.map((id) => [id, []]));
    if (profileIds.length === 0) return out;
    const rows = await this.db.client.cohortMember.findMany({
      where: { profileId: { in: profileIds } },
      select: { profileId: true, cohortId: true },
    });
    for (const r of rows) out.get(r.profileId)?.push(r.cohortId);
    return out;
  }

  async cohorts(ids: string[] | 'all'): Promise<CohortRow[]> {
    const rows = await this.db.client.cohort.findMany({
      where: { state: 'active', ...(ids === 'all' ? {} : { id: { in: ids } }) },
      orderBy: [{ kind: 'desc' }, { studyYear: 'asc' }, { name: 'asc' }],
    });
    return rows.map((c) => ({
      id: c.id,
      ref: c.externalRef,
      name: c.name,
      kind: c.kind,
      parentRef: c.parentRef,
      studyYear: c.studyYear,
      updatedAt: c.updatedAt,
    }));
  }

  /** Every supervision row of the church (system mode). */
  async allGrants(): Promise<SupervisionRow[]> {
    const rows = await this.db.client.supervision.findMany({ orderBy: { assignmentRef: 'asc' } });
    return rows.map((r) => ({
      assignmentRef: r.assignmentRef,
      profileId: r.profileId,
      scope: r.scope as SupervisionRow['scope'],
      cohortId: r.cohortId,
      gender: r.gender as SupervisionRow['gender'],
      studyYear: r.studyYear,
      permissions: r.permissions as Permission[],
    }));
  }

  /** Profiles that serve (hold a cohort assignment) in any of these cohorts. */
  async servantsIn(cohortIds: string[]): Promise<string[]> {
    if (cohortIds.length === 0) return [];
    const rows = await this.db.client.supervision.findMany({
      where: { scope: 'cohort', cohortId: { in: cohortIds } },
      select: { profileId: true },
      distinct: ['profileId'],
    });
    return rows.map((r) => r.profileId);
  }

  /** The cohort assignments on these cohorts, with their scope (boys, girls, study year). */
  async assignmentsOn(cohortIds: string[]): Promise<SupervisionRow[]> {
    if (cohortIds.length === 0) return [];
    const rows = await this.db.client.supervision.findMany({
      where: { scope: 'cohort', cohortId: { in: cohortIds } },
      orderBy: { assignmentRef: 'asc' },
    });
    return rows.map((r) => ({
      assignmentRef: r.assignmentRef,
      profileId: r.profileId,
      scope: r.scope as SupervisionRow['scope'],
      cohortId: r.cohortId,
      gender: r.gender as SupervisionRow['gender'],
      studyYear: r.studyYear,
      permissions: r.permissions as Permission[],
    }));
  }

  /** For each profile, the cohorts it serves in (one query). */
  async servesInMany(profileIds: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>(profileIds.map((id) => [id, []]));
    if (profileIds.length === 0) return out;
    const rows = await this.db.client.supervision.findMany({
      where: { profileId: { in: profileIds }, scope: 'cohort' },
      select: { profileId: true, cohortId: true },
    });
    for (const r of rows) if (r.cohortId) out.get(r.profileId)?.push(r.cohortId);
    return out;
  }
}
