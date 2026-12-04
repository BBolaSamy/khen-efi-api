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

  /** The open requests of the members he follows (within his scope), and those sent here. */
  async list(accountId: string, cohortId: string): Promise<LinkRequestView[]> {
    return this.access.run(accountId, 'link-requests.list', async (servant) => {
      const cohorts = await this.access.cohortSubtree(servant, cohortId);
      const views = await this.identity.openLinkRequests(
        await this.followedIn(servant, cohorts),
        cohorts,
      );
      return this.withinReach(servant, views);
    });
  }

  async approve(accountId: string, requestId: string, personRef?: string) {
    return this.access.run(accountId, 'link-requests.approve', async (servant) => {
      const profiles = await this.profilesOf(requestId);
      let chosen: string | undefined;
      if (personRef !== undefined) {
        chosen = (await this.identity.profileIdOf(servant.tenantId, personRef)) ?? undefined;
        if (!chosen) throw new CoreError('person_not_synced');
      }
      // The person the approval links must be one he follows, not only one of the candidates.
      const linked = chosen ?? (profiles.length === 1 ? profiles[0] : undefined);
      await this.assertMayReview(servant, requestId, profiles, linked);
      const [view] = await this.withinReach(servant, [
        await this.identity.approveLink(requestId, accountId, chosen),
      ]);
      return view!;
    });
  }

  async reject(accountId: string, requestId: string) {
    return this.access.run(accountId, 'link-requests.reject', async (servant) => {
      await this.assertMayReview(servant, requestId, await this.profilesOf(requestId));
      const [view] = await this.withinReach(servant, [
        await this.identity.rejectLink(requestId, accountId),
      ]);
      return view!;
    });
  }

  /** Confirms every provisional high-tier link of the members he follows in the cohort. */
  async approveAll(accountId: string, cohortId: string): Promise<number> {
    return this.access.run(accountId, 'link-requests.approve-all', async (servant) => {
      const cohorts = await this.access.cohortSubtree(servant, cohortId);
      return this.identity.approveAllHighLinks(await this.followedIn(servant, cohorts), accountId);
    });
  }

  /** The members of these cohorts within the servant's scope (boys, girls, study year). */
  private async followedIn(servant: Servant, cohorts: string[]): Promise<string[]> {
    const members = await this.repo.membersOf(cohorts);
    const followed = await this.access.followed(servant, members);
    return members.filter((id) => followed.has(id));
  }

  /**
   * Each request's `held`, cut to the people he follows (owner, 3 December 2026). A join without
   * a class link is matched across the church, so one request may hold another class's child,
   * whose name and birth date he may not read (A2). The priest keeps every candidate.
   */
  private async withinReach(
    servant: Servant,
    views: LinkRequestView[],
  ): Promise<LinkRequestView[]> {
    if (this.access.reach(servant).all) return views;
    const heldIn = (vs: LinkRequestView[]) => [
      ...new Set(vs.flatMap((v) => v.held.map((h) => h.profileId))),
    ];
    const followed = await this.access.followed(servant, heldIn(views.filter((v) => !v.written)));
    const out: LinkRequestView[] = [];
    for (const v of views) {
      // A written request's people count as members of the class it was sent to, as in review.
      const mayOpen = v.written
        ? await this.access.followed(servant, heldIn([v]), 'view', [v.written.cohortId])
        : followed;
      out.push({ ...v, held: v.held.filter((h) => mayOpen.has(h.profileId)) });
    }
    return out;
  }

  /** The profile and the candidates of a request; 404 for an unknown one. */
  private async profilesOf(requestId: string): Promise<string[]> {
    const profiles = UUID.test(requestId)
      ? await this.identity.linkRequestProfiles(requestId)
      : null;
    if (!profiles) throw new CoreError('not_found', 'Unknown link request');
    return profiles;
  }

  /**
   * The servant reviews the request of a person he follows (design sections 7 and 9: the
   * person's class servant, within his assignment's scope). `linked`: the profile an approval
   * links, which must be one he follows; otherwise one of the request's people must be.
   */
  private async assertMayReview(
    servant: Servant,
    requestId: string,
    profiles: string[],
    linked?: string,
  ): Promise<void> {
    const reach = this.access.reach(servant);
    if (reach.all) return;
    const sentTo = await this.identity.linkRequestCohort(requestId);
    const followed = await this.access.followed(servant, profiles, 'view', sentTo ? [sentTo] : []);
    const allowed =
      linked !== undefined
        ? followed.has(linked)
        : profiles.some((p) => followed.has(p)) ||
          // A request written from a class link, with nobody to point to yet.
          (profiles.length === 0 && sentTo !== null && reach.cohortIds.has(sentTo));
    if (!allowed) throw new CoreError('forbidden', 'This request is not in your cohorts');
  }
}
