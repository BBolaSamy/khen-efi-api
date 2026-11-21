import { Injectable } from '@nestjs/common';
import { CLASS_INVITE, LinkRequestView, LinkReviewService, PeopleService } from '../../identity';
import { SignedTokens } from '../../../platform/auth/signed-token';
import { SystemWork } from '../../../platform/database/system-work';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { SupervisionRepository } from '../infra/supervision.repository';

/** How long a class invite link works (assumption 101). */
export const INVITE_DAYS = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The cohorts a servant may review: every cohort of the church, or these. */
type Reach = { all: true } | { all: false; cohortIds: Set<string> };

/**
 * Link requests, for the class servant (design section 7, S-033). The caller is the servant
 * behind a Church Admin session; he must be assigned (with "view") to the cohort, or be the
 * priest. The review reads several profiles, so it runs as system work for his church.
 */
@Injectable()
export class LinkRequestsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly links: LinkReviewService,
    private readonly people: PeopleService,
    private readonly repo: SupervisionRepository,
    private readonly tokens: SignedTokens,
  ) {}

  /**
   * A class invite link (S-035): a signed token naming the church and the cohort, so
   * parents who open it are matched inside that class only.
   */
  async invite(
    accountId: string,
    cohortId: string,
    now = new Date(),
  ): Promise<{ token: string; expiresAt: Date }> {
    return this.asServant(accountId, 'cohorts.invite', async (servant, tenantId) => {
      await this.reviewableSubtree(servant, cohortId);
      const expiresAt = new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60_000);
      const token = this.tokens.sign(CLASS_INVITE, { t: tenantId, c: cohortId }, expiresAt);
      return { token, expiresAt };
    });
  }

  async list(accountId: string, cohortId: string): Promise<LinkRequestView[]> {
    return this.asServant(accountId, 'link-requests.list', async (servant) => {
      const cohorts = await this.reviewableSubtree(servant, cohortId);
      return this.links.openFor(await this.repo.membersOf(cohorts));
    });
  }

  async approve(accountId: string, requestId: string, personRef?: string) {
    return this.asServant(accountId, 'link-requests.approve', async (servant, tenantId) => {
      await this.assertMayReviewRequest(servant, requestId);
      let chosen: string | undefined;
      if (personRef !== undefined) {
        chosen = (await this.people.profileIdOf(tenantId, personRef)) ?? undefined;
        if (!chosen) throw new CoreError('person_not_synced');
      }
      return this.links.approve(requestId, accountId, chosen);
    });
  }

  async reject(accountId: string, requestId: string) {
    return this.asServant(accountId, 'link-requests.reject', async (servant) => {
      await this.assertMayReviewRequest(servant, requestId);
      return this.links.reject(requestId, accountId);
    });
  }

  /** Confirms every provisional high-tier link of the cohort. */
  async approveAll(accountId: string, cohortId: string): Promise<number> {
    return this.asServant(accountId, 'link-requests.approve-all', async (servant) => {
      const cohorts = await this.reviewableSubtree(servant, cohortId);
      return this.links.approveAllHigh(await this.repo.membersOf(cohorts), accountId);
    });
  }

  /** Finds the servant behind the session, then runs as system work for his church. */
  private async asServant<T>(
    accountId: string,
    reason: string,
    fn: (servantProfileId: string, tenantId: string) => Promise<T>,
  ): Promise<T> {
    const self = await this.uow.run({ accountId }, () => this.links.selfProfile(accountId));
    if (!self) throw new CoreError('forbidden', 'Only a servant may review link requests');
    return this.system.forTenantInRequest(self.tenantId, reason, () =>
      fn(self.profileId, self.tenantId),
    );
  }

  private async reach(servantProfileId: string): Promise<Reach> {
    const grants = (await this.repo.grantsOf(servantProfileId)).filter((g) =>
      g.permissions.includes('view'),
    );
    if (grants.some((g) => g.scope === 'tenant')) return { all: true };
    const ids = new Set<string>();
    for (const g of grants) {
      if (g.cohortId) for (const id of await this.repo.subtree(g.cohortId)) ids.add(id);
    }
    return { all: false, cohortIds: ids };
  }

  /** The cohort and the cohorts under it, if the servant may review it. */
  private async reviewableSubtree(servantProfileId: string, cohortId: string): Promise<string[]> {
    if (!UUID.test(cohortId) || !(await this.repo.cohortExists(cohortId))) {
      throw new CoreError('not_found', 'Unknown cohort');
    }
    const reach = await this.reach(servantProfileId);
    if (!reach.all && !reach.cohortIds.has(cohortId)) {
      throw new CoreError('forbidden', 'You are not assigned to this cohort');
    }
    return this.repo.subtree(cohortId);
  }

  private async assertMayReviewRequest(servantProfileId: string, requestId: string): Promise<void> {
    const profiles = UUID.test(requestId) ? await this.links.profilesOf(requestId) : null;
    if (!profiles) throw new CoreError('not_found', 'Unknown link request');
    const reach = await this.reach(servantProfileId);
    if (reach.all) return;
    const cohorts = await this.repo.cohortsOf(profiles);
    if (!cohorts.some((c) => reach.cohortIds.has(c))) {
      throw new CoreError('forbidden', 'This request is not in your cohorts');
    }
  }
}
