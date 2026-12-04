import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { FEATURE_GATE, FeatureGate } from '../../../platform/ports/feature-gate';
import { Prisma } from '@prisma/client';
import { ProfileAccess, ProfileGrant } from '../../../platform/auth/profile-access';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { DEFAULT_FACET, mergeFacets, ProfileFacet, ProfileRole, Stage } from '../domain/profile';
import { ProfileRepository } from '../infra/profile.repository';
import { UnlockRepository } from '../infra/unlock.repository';

export interface ProfileSummary extends ProfileFacet {
  id: string;
  displayName: string;
  role: ProfileRole;
  pinProtected: boolean;
}

export interface ProfileRef {
  profileId: string;
  tenantId: string;
}

/** Another module adds its part of the picker (stage and program, features). */
export type FacetProvider = (profiles: ProfileRef[]) => Promise<Map<string, Partial<ProfileFacet>>>;

/** Runs in the transaction that creates a profile (programs enrolls it in its stage). */
export type ProfileCreatedHook = (profile: ProfileRef & { stage: Stage }) => Promise<void>;

/** Another module says whether a profile already holds its data (notebook: marks). */
export type DataProbe = (profileId: string) => Promise<boolean>;

/** A module deletes its data of one profile and says how many rows of each kind (S-075). */
export type Eraser = (profileId: string) => Promise<Record<string, number>>;

/** supervision says who the members of a cohort (and the cohorts under it) are. */
export type CohortMembers = (cohortId: string) => Promise<string[]>;

/** A fixed church for profiles made with the development endpoint. Never in production. */
export const DEV_TENANT_ID = '01937000-0000-7000-8000-0000000000de';

/**
 * Profiles of an account. Modules that depend on identity extend it by registering facets
 * and hooks in their own onModuleInit, so identity never imports them.
 */
@Injectable()
export class ProfilesService implements ProfileAccess {
  private readonly facets = new Map<string, FacetProvider>();
  private readonly createdHooks = new Map<string, ProfileCreatedHook>();
  private readonly dataProbes = new Map<string, DataProbe>();
  private cohortMembersOf?: CohortMembers;
  private readonly erasers = new Map<string, Eraser>();

  constructor(
    private readonly uow: UnitOfWork,
    private readonly profiles: ProfileRepository,
    private readonly unlocks: UnlockRepository,
    private readonly moduleRef: ModuleRef,
  ) {}

  private gate?: FeatureGate | null;

  /** The features port, when the features module is loaded. */
  private features(): FeatureGate | null {
    if (this.gate === undefined) {
      try {
        this.gate = this.moduleRef.get<FeatureGate>(FEATURE_GATE, { strict: false });
      } catch {
        this.gate = null;
      }
    }
    return this.gate;
  }

  /** The first name of the profile's owner, for the start of a notification. */
  async firstName(profileId: string): Promise<string> {
    const name = await this.profiles.displayName(profileId);
    return name?.trim().split(/\s+/)[0] ?? '';
  }

  /** Tells every module a profile was made (programs enrolls it in its stage). */
  async announceCreated(profile: ProfileRef & { stage: Stage }): Promise<void> {
    for (const hook of this.createdHooks.values()) await hook(profile);
  }

  registerFacet(name: string, provider: FacetProvider): void {
    this.facets.set(name, provider);
  }

  onProfileCreated(name: string, hook: ProfileCreatedHook): void {
    this.createdHooks.set(name, hook);
  }

  registerDataProbe(name: string, probe: DataProbe): void {
    this.dataProbes.set(name, probe);
  }

  registerEraser(name: string, eraser: Eraser): void {
    this.erasers.set(name, eraser);
  }

  /** Every module's data of the profile, deleted in the current unit of work. */
  async eraseModulesData(profileId: string): Promise<Record<string, number>> {
    const removed: Record<string, number> = {};
    for (const erase of this.erasers.values()) Object.assign(removed, await erase(profileId));
    return removed;
  }

  registerCohortMembers(provider: CohortMembers): void {
    this.cohortMembersOf = provider;
  }

  /** The members of a cohort and of the cohorts under it (system mode). */
  async cohortMembers(cohortId: string): Promise<string[]> {
    return this.cohortMembersOf ? this.cohortMembersOf(cohortId) : [];
  }

  /** True when any module holds spiritual data of this profile. */
  async hasSpiritualData(profileId: string): Promise<boolean> {
    for (const probe of this.dataProbes.values()) if (await probe(profileId)) return true;
    return false;
  }

  /** ProfileAccess, used by the global guard on every /v1/profiles/{id}/... request. */
  async grant(
    accountId: string,
    profileId: string,
    sessionId: string,
  ): Promise<ProfileGrant | null> {
    const link = await this.profiles.findLink(accountId, profileId);
    if (!link) return null;
    const locked =
      link.pinProtected && !(await this.unlocks.isUnlocked(sessionId, profileId, new Date()));
    return { tenantId: link.tenantId, role: link.role, locked };
  }

  /** The account's profiles, their churches and its role on each, without facets. */
  async linkedRefs(accountId: string): Promise<(ProfileRef & { role: ProfileRole })[]> {
    const linked = await this.profiles.listForAccount(accountId);
    return linked.map((p) => ({ profileId: p.id, tenantId: p.tenantId, role: p.role }));
  }

  /**
   * The profiles this account may open, with their features (only those the caller's app
   * version can show, when it says its version). Runs in the request's unit of work.
   */
  async list(accountId: string, appVersion?: string | null): Promise<ProfileSummary[]> {
    const linked = await this.profiles.listForAccount(accountId);
    const refs = linked.map((p) => ({ profileId: p.id, tenantId: p.tenantId }));
    const parts = await Promise.all([...this.facets.values()].map((provide) => provide(refs)));
    const gate = this.features();
    if (gate) {
      const features = await gate.effective(refs, appVersion);
      parts.push(
        new Map(refs.map((r) => [r.profileId, { features: features.get(r.profileId) ?? [] }])),
      );
    }
    return linked.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      role: p.role,
      pinProtected: p.pinProtected,
      ...mergeFacets(
        DEFAULT_FACET,
        parts.map((m) => m.get(p.id) ?? {}),
      ),
    }));
  }

  /**
   * Development only: a profile linked to the caller, so the app can be built before
   * linking exists. The op_id becomes the profile id, so a repeat returns the same profile.
   */
  async createDevProfile(
    accountId: string,
    input: {
      opId: string;
      displayName: string;
      stage: Stage;
      role: ProfileRole;
      birthDate?: Date;
      gender?: string;
    },
  ): Promise<ProfileSummary> {
    const scope = { accountId, tenantId: DEV_TENANT_ID, profileId: input.opId };
    await this.uow
      .run(scope, () => this.createDevProfileInUnit(accountId, input))
      .catch((error) => {
        // The id exists where this account cannot see it.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new CoreError('conflict', 'This op_id was used for another profile');
        }
        throw error;
      });
    const summary = await this.uow.run({ accountId }, () => this.list(accountId));
    const created = summary.find((p) => p.id === input.opId);
    if (!created) throw new CoreError('conflict', 'The profile could not be opened');
    return created;
  }

  private async createDevProfileInUnit(
    accountId: string,
    input: Parameters<ProfilesService['createDevProfile']>[1],
  ): Promise<void> {
    await this.profiles.ensureTenant(DEV_TENANT_ID, 'كنيسة التطوير');
    if (await this.profiles.profileExists(input.opId)) {
      if (!(await this.profiles.findLink(accountId, input.opId))) {
        throw new CoreError('conflict', 'This op_id was used for another profile');
      }
      return;
    }
    await this.profiles.createLinked({
      id: input.opId,
      tenantId: DEV_TENANT_ID,
      accountId,
      displayName: input.displayName,
      role: input.role,
      birthDate: input.birthDate,
      gender: input.gender,
    });
    for (const hook of this.createdHooks.values()) {
      await hook({ profileId: input.opId, tenantId: DEV_TENANT_ID, stage: input.stage });
    }
  }
}
