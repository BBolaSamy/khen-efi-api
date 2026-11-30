import { Injectable } from '@nestjs/common';
import { IdentityService } from '../../identity';
import { SystemWork } from '../../../platform/database/system-work';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { type Action, type Grant, mayFollow, type Permission } from '../domain/follow';
import { SupervisionRepository } from '../infra/supervision.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The servant (or priest) behind a Church Admin session. */
export interface Servant {
  accountId: string;
  profileId: string;
  tenantId: string;
  grants: Grant[];
}

/** The cohorts a servant reaches with a permission: every cohort, or these. */
export type Reach = { all: true } | { all: false; cohortIds: Set<string> };

/**
 * Who is calling from Church Admin, and what he may see (design section 9). Permissions
 * come from the synced assignments only, never from the token. The work then runs as system
 * work for his church, because a follower reads several profiles.
 */
@Injectable()
export class ServantAccess {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly identity: IdentityService,
    private readonly repo: SupervisionRepository,
  ) {}

  async run<T>(
    accountId: string,
    reason: string,
    fn: (servant: Servant) => Promise<T>,
  ): Promise<T> {
    const self = await this.uow.run({ accountId }, () => this.identity.selfProfile(accountId));
    if (!self) throw new CoreError('forbidden', 'Only a servant may do this');
    return this.system.forTenantInRequest(self.tenantId, reason, async () =>
      fn({ accountId, ...self, grants: await this.grants(self.profileId) }),
    );
  }

  async grants(profileId: string): Promise<Grant[]> {
    const rows = await this.repo.grantsOf(profileId);
    return Promise.all(
      rows.map(async (r) => ({
        scope: r.scope,
        cohortIds: new Set(r.cohortId ? await this.repo.subtree(r.cohortId) : []),
        gender: r.gender,
        studyYear: r.studyYear,
        permissions: r.permissions,
      })),
    );
  }

  reach(servant: Servant, permission: Permission = 'view'): Reach {
    const grants = servant.grants.filter((g) => g.permissions.includes(permission));
    if (grants.some((g) => g.scope === 'tenant')) return { all: true };
    const ids = new Set<string>();
    for (const g of grants) for (const id of g.cohortIds) ids.add(id);
    return { all: false, cohortIds: ids };
  }

  /**
   * Of these profiles, the ones the servant follows (as a makhdoum) with this action: a member
   * of a cohort he reaches, within his assignment's scope (boys, girls, study year), as the
   * person routes decide (design section 9). `alsoIn` is a cohort each counts as a member of
   * too (a request sent from a class link, before the membership is written).
   */
  async followed(
    servant: Servant,
    profileIds: string[],
    action: Action = 'view',
    alsoIn: string[] = [],
  ): Promise<Set<string>> {
    if (profileIds.length === 0) return new Set();
    if (this.reach(servant, action).all) return new Set(profileIds);
    const [facts, memberships] = await Promise.all([
      this.identity.memberFacts(profileIds),
      this.repo.membershipsOf(profileIds),
    ]);
    const byId = new Map(facts.map((f) => [f.profileId, f]));
    return new Set(
      profileIds.filter((id) =>
        mayFollow(
          servant.grants,
          {
            gender: byId.get(id)?.gender ?? null,
            studyYear: byId.get(id)?.studyYear ?? null,
            memberOf: [...(memberships.get(id) ?? []), ...alsoIn],
            servesIn: [],
          },
          action,
        ),
      ),
    );
  }

  /** The cohort and the cohorts under it, if the servant reaches it; 404 or 403 otherwise. */
  async cohortSubtree(servant: Servant, cohortId: string, permission: Permission = 'view') {
    if (!UUID.test(cohortId) || !(await this.repo.cohortExists(cohortId))) {
      throw new CoreError('not_found', 'Unknown cohort');
    }
    // The priest reaches every cohort, for any permission he holds through his role.
    const reach =
      permission === 'follow_servants' && servant.grants.some((g) => g.scope === 'tenant')
        ? ({ all: true } as const)
        : this.reach(servant, permission);
    if (!reach.all && !reach.cohortIds.has(cohortId)) {
      throw new CoreError('forbidden', 'You are not assigned to this cohort');
    }
    return this.repo.subtree(cohortId);
  }
}
