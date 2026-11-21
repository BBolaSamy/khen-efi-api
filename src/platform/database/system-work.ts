import { Injectable } from '@nestjs/common';
import { RequestContext } from '../context/request-context';
import { PrismaService } from './prisma.service';
import { UnitOfWork, UnitOfWorkOptions } from './unit-of-work';

const SYSTEM_TIMEOUT_MS = 10 * 60_000;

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

  /** Every tenant id. The tenant table holds no personal data and has no RLS. */
  async tenantIds(): Promise<string[]> {
    const rows = await this.prisma.tenant.findMany({
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.id);
  }
}
