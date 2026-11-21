import { AsyncLocalStorage } from 'node:async_hooks';
import type { Prisma } from '@prisma/client';

/** Whose data the current work may touch. Empty means no personal row is visible. */
export interface DataScope {
  tenantId?: string;
  profileId?: string;
  accountId?: string;
}

/** Everything known about the work in progress, carried through async calls. */
export interface ContextStore {
  origin: 'http' | 'system' | 'job' | 'outbox';
  requestId?: string;
  scope?: DataScope;
  tx?: Prisma.TransactionClient;
}

const storage = new AsyncLocalStorage<ContextStore>();

export const RequestContext = {
  run<T>(store: ContextStore, fn: () => T): T {
    return storage.run(store, fn);
  },
  current(): ContextStore | undefined {
    return storage.getStore();
  },
};
