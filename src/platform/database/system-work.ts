import { Injectable } from '@nestjs/common';
import { RequestContext } from '../context/request-context';
import { logger } from '../logging/logger';
import { PrismaService } from './prisma.service';
import { UnitOfWork, UnitOfWorkOptions } from './unit-of-work';

const SYSTEM_TIMEOUT_MS = 10 * 60_000;
const REQUEST_SYSTEM_TIMEOUT_MS = 15_000;

/**
 * The one explicit way to work across every profile of a tenant: nightly close, sync,
 * outbox handlers. It sets app.system = on, which the RLS policies accept for that tenant.
 *
 * Not reachable from a controller: the boundary check rejects importing this file from
 * any api/ folder, and it throws if called while handling an HTTP request.
 */
@Injectable()
export class SystemWork {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly prisma: PrismaService,
  ) {}

  forTenant<T>(
    tenantId: string,
    fn: () => Promise<T>,
    options: UnitOfWorkOptions = {},
  ): Promise<T> {
    if (RequestContext.current()?.origin === 'http') {
      throw new Error('SystemWork cannot run inside an HTTP request');
    }
    return this.uow.openSystem(tenantId, fn, { timeoutMs: options.timeoutMs ?? SYSTEM_TIMEOUT_MS });
  }

  /**
   * A request whose own work spans the profiles of one church: matching a guardian's entry
   * against unlinked people, a servant reviewing his class's link requests. The route opens
   * no transaction of its own (@NoTransaction); the service checks who is calling before it
   * calls this, and names the reason, which is logged.
   */
  forTenantInRequest<T>(tenantId: string, reason: string, fn: () => Promise<T>): Promise<T> {
    if (RequestContext.current()?.tx) {
      throw new Error('forTenantInRequest needs a route without its own transaction');
    }
    logger.debug({ tenant_id: tenantId, reason }, 'system work inside a request');
    return this.uow.openSystem(tenantId, fn, { timeoutMs: REQUEST_SYSTEM_TIMEOUT_MS });
  }

  /** Every church, by name (the dashboard's picker, S-106). No personal data, no RLS. */
  async tenants(): Promise<{ id: string; name: string }[]> {
    return this.prisma.tenant.findMany({
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  /** Every tenant id. The tenant table holds no personal data and has no RLS. */
  async tenantIds(): Promise<string[]> {
    const rows = await this.prisma.tenant.findMany({
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }
}
