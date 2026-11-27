import { Injectable, OnModuleInit } from '@nestjs/common';
import { CLASS_INVITE, IdentityService, LinkRequestView, ProfileJoinedClass } from '../../identity';
import { SignedTokens } from '../../../platform/auth/signed-token';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { SupervisionRepository } from '../infra/supervision.repository';
import { Servant, ServantAccess } from './servant-access';

/** How long a class invite link works (assumption 101). */
export const INVITE_DAYS = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Link requests, for the class servant (design section 7, S-033). The caller must reach the
 * cohort with "view" (on it or a service above it), or be the priest.
 */
@Injectable()
export class LinkRequestsService implements OnModuleInit {
  constructor(
    private readonly access: ServantAccess,
    private readonly identity: IdentityService,
    private readonly repo: SupervisionRepository,
    private readonly tokens: SignedTokens,
    private readonly outbox: Outbox,
  ) {}

  /**
   * A profile written from the class link opened (S-080): it is a member of that class from
   * now on, alongside the memberships Church Admin sends (system mode, the profile's church).
   */
  onModuleInit(): void {
    this.outbox.on(ProfileJoinedClass, 'supervision.class-join', async ({ tenantId, payload }) => {
      if (!tenantId) return;
      await this.repo.setMembership(
        tenantId,
        `app-join:${payload.request_id}`,
        payload.cohort_id,
        payload.profile_id,
      );
    });
  }

  /**
   * A class invite link (S-035): a signed token naming the church and the cohort, so
   * parents who open it are matched inside that class only.
   */
  async invite(
    accountId: string,
    cohortId: string,
    now = new Date(),
  ): Promise<{ token: string; expiresAt: Date }> {
    return this.access.run(accountId, 'cohorts.invite', async (servant) => {
      await this.access.cohortSubtree(servant, cohortId);
      const expiresAt = new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60_000);
      const token = this.tokens.sign(CLASS_INVITE, { t: servant.tenantId, c: cohortId }, expiresAt);
      return { token, expiresAt };
    });
  }

  async list(accountId: string, cohortId: string): Promise<LinkRequestView[]> {
    return this.access.run(accountId, 'link-requests.list', async (servant) => {
      const cohorts = await this.access.cohortSubtree(servant, cohortId);
      return this.identity.openLinkRequests(await this.repo.membersOf(cohorts), cohorts);
    });
  }

  async approve(accountId: string, requestId: string, personRef?: string) {
    return this.access.run(accountId, 'link-requests.approve', async (servant) => {
      await this.assertMayReviewRequest(servant, requestId);
      let chosen: string | undefined;
      if (personRef !== undefined) {
        chosen = (await this.identity.profileIdOf(servant.tenantId, personRef)) ?? undefined;
        if (!chosen) throw new CoreError('person_not_synced');
      }
      return this.identity.approveLink(requestId, accountId, chosen);
    });
  }

  async reject(accountId: string, requestId: string) {
    return this.access.run(accountId, 'link-requests.reject', async (servant) => {
      await this.assertMayReviewRequest(servant, requestId);
      return this.identity.rejectLink(requestId, accountId);
    });
  }

  /** Confirms every provisional high-tier link of the cohort. */
  async approveAll(accountId: string, cohortId: string): Promise<number> {
    return this.access.run(accountId, 'link-requests.approve-all', async (servant) => {
      const cohorts = await this.access.cohortSubtree(servant, cohortId);
      return this.identity.approveAllHighLinks(await this.repo.membersOf(cohorts), accountId);
    });
  }

  private async assertMayReviewRequest(servant: Servant, requestId: string): Promise<void> {
    const profiles = UUID.test(requestId)
      ? await this.identity.linkRequestProfiles(requestId)
      : null;
    if (!profiles) throw new CoreError('not_found', 'Unknown link request');
    const reach = this.access.reach(servant);
    if (reach.all) return;
    const sentTo = await this.identity.linkRequestCohort(requestId);
    const cohorts = [...(await this.repo.cohortsOf(profiles)), ...(sentTo ? [sentTo] : [])];
    if (!cohorts.some((c) => reach.cohortIds.has(c))) {
      throw new CoreError('forbidden', 'This request is not in your cohorts');
    }
  }
}
