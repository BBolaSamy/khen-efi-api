import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ProgramsService } from '../../programs';
import { SupervisionService } from '../../supervision';
import { ADMIN_ACCESS, AdminAccess } from '../../../platform/auth/admin-access';
import { SystemWork } from '../../../platform/database/system-work';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { explain, Scope, Source } from '../domain/resolve';
import { FeatureChanged } from '../events';
import { FeatureRepository } from '../infra/feature.repository';

export interface FeatureCell {
  enabled: boolean;
  /** The level that decided it: the row's own setting, or a broader one it inherits. */
  source: Source;
}

export interface FeatureRow {
  scope: Scope;
  ref: string;
  name: string;
  features: Record<string, FeatureCell>;
}

/**
 * The dashboard's features table (design section 10): services against features, with the
 * stages and the church, and the switches. Only an account with Church Admin's admin
 * permission; every change is logged and emits feature.changed. Nothing is ever deleted.
 */
@Injectable()
export class AdminFeaturesService {
  private access?: AdminAccess;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly moduleRef: ModuleRef,
    private readonly repo: FeatureRepository,
    private readonly programs: ProgramsService,
    private readonly supervision: SupervisionService,
    private readonly outbox: Outbox,
  ) {}

  async table(accountId: string) {
    return this.asAdmin(accountId, 'admin.features', async (tenantId) => {
      const catalog = await this.repo.catalog();
      const rules = (await this.repo.rules([tenantId])).get(tenantId) ?? [];
      const cells = (place: { stage: string | null; serviceIds: string[] }) =>
        Object.fromEntries(catalog.map((f) => [f.key, explain(f.key, rules, place)]));
      const rows: FeatureRow[] = [
        {
          scope: 'church',
          ref: '',
          name: 'الكنيسة',
          features: cells({ stage: null, serviceIds: [] }),
        },
        ...(await this.programs.stages()).map((stage) => ({
          scope: 'stage' as const,
          ref: stage,
          name: stage,
          features: cells({ stage, serviceIds: [] }),
        })),
        ...(await this.supervision.services()).map((s) => ({
          scope: 'service' as const,
          ref: s.id,
          name: s.name,
          features: cells({ stage: null, serviceIds: [s.id] }),
        })),
      ];
      return { features: catalog.map((f) => ({ key: f.key, name: f.name })), rows };
    });
  }

  async set(
    accountId: string,
    input: { scope: Scope; ref: string; key: string; enabled: boolean; opId: string },
  ) {
    return this.asAdmin(accountId, 'admin.set-feature', async (tenantId) => {
      if (!(await this.repo.catalog()).some((f) => f.key === input.key)) {
        throw new CoreError('not_found', 'Unknown feature');
      }
      if (input.scope === 'stage' && !(await this.programs.stages()).includes(input.ref)) {
        throw new CoreError('not_found', 'Unknown stage');
      }
      if (
        input.scope === 'service' &&
        !(await this.supervision.services()).some((s) => s.id === input.ref)
      ) {
        throw new CoreError('not_found', 'Unknown service');
      }
      if (!(await this.repo.opIdUsed(tenantId, input.opId))) {
        const before = await this.repo.ownSetting(tenantId, input.scope, input.ref, input.key);
        await this.repo.set(tenantId, input.scope, input.ref, input.key, input.enabled);
        await this.repo.logChange({
          tenantId,
          accountId,
          opId: input.opId,
          scope: input.scope,
          scopeRef: input.ref,
          key: input.key,
          from: before?.enabled ?? null,
          to: input.enabled,
        });
        await this.outbox.publish(FeatureChanged, {
          scope: input.scope,
          scope_ref: input.ref,
          feature_key: input.key,
          enabled: input.enabled,
        });
      }
      const now = await this.repo.ownSetting(tenantId, input.scope, input.ref, input.key);
      return {
        scope: input.scope,
        ref: input.ref,
        key: input.key,
        enabled: now?.enabled ?? input.enabled,
      };
    });
  }

  /** Runs as system work for the admin's church; 403 without the admin permission. */
  async asAdmin<T>(accountId: string, reason: string, fn: (tenantId: string) => Promise<T>) {
    this.access ??= this.moduleRef.get<AdminAccess>(ADMIN_ACCESS, { strict: false });
    const tenantId = await this.uow.run({ accountId }, () => this.access!.adminChurch(accountId));
    if (!tenantId)
      throw new CoreError('forbidden', "Only a holder of Church Admin's admin permission");
    return this.system.forTenantInRequest(tenantId, reason, () => fn(tenantId));
  }
}
