import { Injectable } from '@nestjs/common';
import { IdentityService } from '../../identity';
import { SystemWork } from '../../../platform/database/system-work';
import { grantAllows, Permission, Target } from '../domain/follow';
import { AccessLogRepository } from '../infra/access-log.repository';
import { SupervisionRepository } from '../infra/supervision.repository';

export interface Follower {
  name: string;
  role: 'priest' | 'service_leader' | 'servant';
  permissions: Permission[];
  lastViewedAt: Date | null;
}

/**
 * "Who follows me" (design section 9): everyone who holds a permission on the profile, with
 * which permission and the last time each one looked. For the profile's owner.
 */
@Injectable()
export class FollowersService {
  constructor(
    private readonly system: SystemWork,
    private readonly repo: SupervisionRepository,
    private readonly identity: IdentityService,
    private readonly log: AccessLogRepository,
  ) {}

  async followers(tenantId: string, profileId: string): Promise<Follower[]> {
    return this.system.forTenantInRequest(tenantId, 'profiles.followers', async () => {
      const [facts] = await this.identity.memberFacts([profileId]);
      const target: Target = {
        gender: facts?.gender ?? null,
        studyYear: facts?.studyYear ?? null,
        memberOf: (await this.repo.membershipsOf([profileId])).get(profileId) ?? [],
        servesIn: await this.repo.servesIn(profileId),
      };
      const byFollower = new Map<
        string,
        { role: Follower['role']; permissions: Set<Permission> }
      >();
      const subtrees = new Map<string, Set<string>>();
      for (const row of await this.repo.allGrants()) {
        if (row.profileId === profileId) continue;
        if (row.cohortId && !subtrees.has(row.cohortId)) {
          subtrees.set(row.cohortId, new Set(await this.repo.subtree(row.cohortId)));
        }
        const grant = {
          scope: row.scope,
          cohortIds: row.cohortId ? subtrees.get(row.cohortId)! : new Set<string>(),
          gender: row.gender,
          studyYear: row.studyYear,
          permissions: row.permissions,
        };
        const granted = (['view', 'set_rule'] as const).filter((a) =>
          grantAllows(grant, target, a),
        );
        if (granted.length === 0) continue;
        const role: Follower['role'] =
          row.scope === 'tenant'
            ? 'priest'
            : row.permissions.includes('follow_servants') &&
                target.servesIn.some((c) => grant.cohortIds.has(c))
              ? 'service_leader'
              : 'servant';
        const entry = byFollower.get(row.profileId) ?? { role, permissions: new Set<Permission>() };
        if (role === 'priest' || (role === 'service_leader' && entry.role === 'servant'))
          entry.role = role;
        for (const p of granted) entry.permissions.add(p);
        byFollower.set(row.profileId, entry);
      }
      const ids = [...byFollower.keys()];
      const [names, views] = await Promise.all([
        this.identity.profileNames(ids),
        this.log.lastViews(profileId),
      ]);
      return ids
        .map((id) => ({
          name: names.get(id) ?? '',
          role: byFollower.get(id)!.role,
          permissions: [...byFollower.get(id)!.permissions].sort(),
          lastViewedAt: views.get(id) ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    });
  }
}
