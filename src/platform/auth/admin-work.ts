import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemWork } from '../database/system-work';
import { UnitOfWork } from '../database/unit-of-work';
import { CoreError } from '../errors/core-error';
import { ADMIN_ACCESS, AdminAccess } from './admin-access';

/**
 * The dashboard's routes (scope `admin`): the work runs as system work for the church the
 * account administers, and answers 403 when it holds no admin permission. The route must
 * have no transaction of its own (`@NoTransaction()`).
 */
@Injectable()
export class AdminWork {
  private access?: AdminAccess;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** The church this account administers, or 403. */
  async church(accountId: string): Promise<string> {
    this.access ??= this.moduleRef.get<AdminAccess>(ADMIN_ACCESS, { strict: false });
    const tenantId = await this.uow.run({ accountId }, () => this.access!.adminChurch(accountId));
    if (!tenantId)
      throw new CoreError('forbidden', "Only a holder of Church Admin's admin permission");
    return tenantId;
  }

  async run<T>(accountId: string, reason: string, fn: (tenantId: string) => Promise<T>) {
    const tenantId = await this.church(accountId);
    return this.system.forTenantInRequest(tenantId, reason, () => fn(tenantId));
  }
}
