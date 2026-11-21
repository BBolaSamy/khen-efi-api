import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ContextStore, DataScope, RequestContext } from '../context/request-context';
import { PrismaService } from './prisma.service';

export interface UnitOfWorkOptions {
  /** Longest the transaction may stay open. Requests are short; jobs pass more. */
  timeoutMs?: number;
}

const REQUEST_TIMEOUT_MS = 15_000;

/** SET LOCAL of the scope, first statement of every unit. Ends with the transaction. */
export async function applyScope(
  tx: Prisma.TransactionClient,
  scope: DataScope,
  system: boolean,
): Promise<void> {
  await tx.$queryRaw`
    SELECT set_config('app.tenant_id', ${scope.tenantId ?? ''}, true),
           set_config('app.profile_id', ${scope.profileId ?? ''}, true),
           set_config('app.account_id', ${scope.accountId ?? ''}, true),
           set_config('app.system', ${system ? 'on' : ''}, true)`;
}

/**
 * One transaction per unit of work. Before any query it runs SET LOCAL for app.tenant_id,
 * app.profile_id and app.account_id, so the settings end with the transaction and cannot
 * leak to the next user of the pooled connection. Repositories read the transaction
 * through `Db.client`.
 */
@Injectable()
export class UnitOfWork {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(scope: DataScope, fn: () => Promise<T>, options: UnitOfWorkOptions = {}): Promise<T> {
    return this.open(scope, false, fn, options);
  }

  /**
   * @internal Used by SystemWork, and by the transaction interceptor for an integration
   * request whose server key the auth guard has checked.
   */
  openSystem<T>(tenantId: string, fn: () => Promise<T>, options: UnitOfWorkOptions): Promise<T> {
    return this.open({ tenantId }, true, fn, options);
  }

  private open<T>(
    scope: DataScope,
    system: boolean,
    fn: () => Promise<T>,
    options: UnitOfWorkOptions,
  ): Promise<T> {
    const outer = RequestContext.current();
    if (outer?.tx) throw new Error('A unit of work is already open; nested units are not allowed');

    return this.prisma.$transaction(
      async (tx) => {
        await applyScope(tx, scope, system);
        const store: ContextStore = {
          origin: outer?.origin ?? (system ? 'system' : 'job'),
          requestId: outer?.requestId,
          scope,
          tx,
        };
        return RequestContext.run(store, fn);
      },
      {
        timeout: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
  }
}
