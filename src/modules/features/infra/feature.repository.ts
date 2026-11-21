import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { FeatureRule, Scope } from '../domain/resolve';

export interface FeatureRow {
  key: string;
  name: string;
  minAppVersion: string | null;
}

/** feature, feature_default (reference) and feature_setting (one church). */
@Injectable()
export class FeatureRepository {
  constructor(private readonly db: Db) {}

  async catalog(): Promise<FeatureRow[]> {
    return this.db.client.feature.findMany({
      select: { key: true, name: true, minAppVersion: true },
      orderBy: { key: 'asc' },
    });
  }

  /** The defaults and the settings of these churches (as far as the scope may read them). */
  async rules(tenantIds: string[]): Promise<Map<string, FeatureRule[]>> {
    const defaults = (await this.db.client.featureDefault.findMany()).map((d) => ({
      scope: d.scope as Scope,
      scopeRef: d.scopeRef,
      key: d.featureKey,
      enabled: d.enabled,
      own: false,
    }));
    const settings = await this.db.client.featureSetting.findMany({
      where: { tenantId: { in: tenantIds } },
    });
    return new Map(
      tenantIds.map((t) => [
        t,
        [
          ...defaults,
          ...settings
            .filter((s) => s.tenantId === t)
            .map((s) => ({
              scope: s.scope as Scope,
              scopeRef: s.scopeRef,
              key: s.featureKey,
              enabled: s.enabled,
              own: true,
            })),
        ],
      ]),
    );
  }
}
