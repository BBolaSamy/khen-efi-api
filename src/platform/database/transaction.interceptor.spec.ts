import { CallHandler, Controller, ExecutionContext, Get } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { NoTransaction, TransactionInterceptor } from './transaction.interceptor';
import type { UnitOfWork } from './unit-of-work';

@Controller()
class Sample {
  @Get() scoped(): void {}
  @NoTransaction() @Get() open(): void {}
}

function contextFor(handler: keyof Sample, request: object): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => Sample.prototype[handler],
    getClass: () => Sample,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('TransactionInterceptor', () => {
  const run = jest.fn((_scope: unknown, fn: () => Promise<unknown>) => fn());
  const interceptor = new TransactionInterceptor({ run } as unknown as UnitOfWork, new Reflector());
  const next: CallHandler = { handle: () => of('body') };

  beforeEach(() => run.mockClear());

  it('runs the handler inside a unit of work scoped to the checked profile', async () => {
    const scope = { tenantId: 't', profileId: 'p', accountId: 'a' };
    const result = await lastValueFrom(
      interceptor.intercept(contextFor('scoped', { coreScope: scope }), next),
    );
    expect(result).toBe('body');
    expect(run).toHaveBeenCalledWith(scope, expect.any(Function));
  });

  it('uses an empty scope when no profile was checked, so no personal row is visible', async () => {
    await lastValueFrom(interceptor.intercept(contextFor('scoped', {}), next));
    expect(run).toHaveBeenCalledWith({}, expect.any(Function));
  });

  it('opens no transaction for @NoTransaction handlers', async () => {
    await lastValueFrom(interceptor.intercept(contextFor('open', {}), next));
    expect(run).not.toHaveBeenCalled();
  });
});
