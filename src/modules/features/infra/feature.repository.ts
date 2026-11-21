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

  /** Every church's defaults: reference data seeded by migrations, read once (S-077). */
  private defaultRules?: Promise<FeatureRule[]>;

  private defaults(): Promise<FeatureRule[]> {
    this.defaultRules ??= this.db.client.featureDefault.findMany().then((rows) =>
      rows.map((d) => ({
        scope: d.scope as Scope,
        scopeRef: d.scopeRef,
        key: d.featureKey,
        enabled: d.enabled,
        own: false,
      })),
    );
    return this.defaultRules;
  }

  /** The defaults and the settings of these churches (as far as the scope may read them). */
  async rules(tenantIds: string[]): Promise<Map<string, FeatureRule[]>> {
    const defaults = await this.defaults();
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

  async ownSetting(tenantId: string, scope: Scope, scopeRef: string, key: string) {
    return this.db.client.featureSetting.findUnique({
      where: { tenantId_scope_scopeRef_featureKey: { tenantId, scope, scopeRef, featureKey: key } },
    });
  }

  async set(tenantId: string, scope: Scope, scopeRef: string, key: string, enabled: boolean) {
    await this.db.client.featureSetting.upsert({
      where: { tenantId_scope_scopeRef_featureKey: { tenantId, scope, scopeRef, featureKey: key } },
      update: { enabled, updatedAt: new Date() },
      create: { tenantId, scope, scopeRef, featureKey: key, enabled },
    });
  }

  async opIdUsed(tenantId: string, opId: string): Promise<boolean> {
    return (await this.db.client.featureChangeLog.count({ where: { tenantId, opId } })) > 0;
  }

  async logChange(input: {
    tenantId: string;
    accountId: string;
    opId: string;
    scope: Scope;
    scopeRef: string;
    key: string;
    from: boolean | null;
    to: boolean;
  }): Promise<void> {
    await this.db.client.featureChangeLog.create({
      data: {
        tenantId: input.tenantId,
        accountId: input.accountId,
        opId: input.opId,
        scope: input.scope,
        scopeRef: input.scopeRef,
        featureKey: input.key,
        fromEnabled: input.from,
        toEnabled: input.to,
      },
    });
  }
}
