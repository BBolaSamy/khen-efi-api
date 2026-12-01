import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemWork } from '../database/system-work';
import { UnitOfWork } from '../database/unit-of-work';
import { CoreError } from '../errors/core-error';
import { ADMIN_ACCESS, AdminAccess } from './admin-access';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The dashboard's routes (scope `admin`): only a system admin (S-106), who sees every church.
 * A route about one church takes `?church=<id>`; without it, the only church on the server, or
 * 422 when there are several. The route must have no transaction of its own (`@NoTransaction()`).
 */
@Injectable()
export class AdminWork {
  private access?: AdminAccess;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** 403 unless the account is an active system admin. */
  async require(accountId: string): Promise<{ role: 'owner' | 'admin' }> {
    this.access ??= this.moduleRef.get<AdminAccess>(ADMIN_ACCESS, { strict: false });
    const admin = await this.uow.run({ accountId }, () => this.access!.systemAdmin(accountId));
    if (!admin) throw new CoreError('forbidden', 'Only a system admin of the dashboard');
    return admin;
  }

  /** Every church on this server, by name. */
  async churches(accountId: string): Promise<{ id: string; name: string }[]> {
    await this.require(accountId);
    return this.system.tenants();
  }

  /** The church a route works on: the one asked for, or the only one. */
  async church(accountId: string, requested?: string): Promise<string> {
    const churches = await this.churches(accountId);
    if (requested !== undefined && requested !== '') {
      if (!UUID.test(requested) || !churches.some((c) => c.id === requested))
        throw new CoreError('not_found', 'Unknown church');
      return requested;
    }
    if (churches.length === 1) return churches[0]!.id;
    if (churches.length === 0) throw new CoreError('not_found', 'No church on this server yet');
    throw new CoreError('validation_failed', 'church is required: this server has several', {
      fields: [{ field: 'church', problems: ['is required when the server has several churches'] }],
    });
  }

  /** Work for one church, in system mode for it. */
  async run<T>(
    accountId: string,
    reason: string,
    fn: (tenantId: string) => Promise<T>,
    church?: string,
  ): Promise<T> {
    const tenantId = await this.church(accountId, church);
    return this.system.forTenantInRequest(tenantId, reason, () => fn(tenantId));
  }

  /** Work that belongs to no church (the server's traffic): its own unit of work. */
  async runGlobal<T>(accountId: string, fn: () => Promise<T>): Promise<T> {
    await this.require(accountId);
    return this.uow.run({ accountId }, fn);
  }
}
