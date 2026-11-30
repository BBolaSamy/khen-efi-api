import { Injectable } from '@nestjs/common';
import { ProgramsService } from '../../programs';
import { SupervisionService } from '../../supervision';
import { featureOn, onForServices, resolveFeatures, versionAtLeast } from '../domain/resolve';
import { FeatureRepository } from '../infra/feature.repository';
import type { FeatureGate } from '../../../platform/ports/feature-gate';

/** A profile and its church. */
export interface ProfileRef {
  profileId: string;
  tenantId: string;
}

/**
 * Features per church, stage and service (design section 10): which ones each profile has.
 * A fixed number of queries for any number of profiles.
 */
@Injectable()
export class FeaturesService implements FeatureGate {
  constructor(
    private readonly repo: FeatureRepository,
    private readonly programs: ProgramsService,
    private readonly supervision: SupervisionService,
  ) {}

  /** The effective features of each profile; with an app version, only those it can show. */
  async effective(refs: ProfileRef[], appVersion?: string | null): Promise<Map<string, string[]>> {
    if (refs.length === 0) return new Map();
    const ids = refs.map((r) => r.profileId);
    const [catalog, rules, enrollments, services] = await Promise.all([
      this.repo.catalog(),
      this.repo.rules([...new Set(refs.map((r) => r.tenantId))]),
      this.programs.currentMany(ids),
      this.supervision.servicesOf(ids),
    ]);
    const keys = catalog
      .filter((f) => appVersion === undefined || versionAtLeast(appVersion, f.minAppVersion))
      .map((f) => f.key);
    return new Map(
      refs.map((r) => [
        r.profileId,
        resolveFeatures(keys, rules.get(r.tenantId) ?? [], {
          stage: enrollments.get(r.profileId)?.stage ?? null,
          serviceIds: services.get(r.profileId) ?? [],
        }),
      ]),
    );
  }

  /** A Church Admin screen of the feature: on for some place in these services (null: any). */
  async isOnForServices(
    tenantId: string,
    key: string,
    serviceIds: string[] | null,
  ): Promise<boolean> {
    const [rules, stages] = await Promise.all([
      this.repo.rules([tenantId]),
      this.programs.stages(),
    ]);
    return onForServices(key, rules.get(tenantId) ?? [], stages, serviceIds);
  }

  /** One feature for one profile: the guard's question, without reading the catalog. */
  async isOn(ref: ProfileRef, key: string): Promise<boolean> {
    const [rules, enrollments, services] = await Promise.all([
      this.repo.rules([ref.tenantId]),
      this.programs.currentMany([ref.profileId]),
      this.supervision.servicesOf([ref.profileId]),
    ]);
    return featureOn(key, rules.get(ref.tenantId) ?? [], {
      stage: enrollments.get(ref.profileId)?.stage ?? null,
      serviceIds: services.get(ref.profileId) ?? [],
    });
  }
}
