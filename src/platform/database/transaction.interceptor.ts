import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, lastValueFrom, Observable } from 'rxjs';
import { DataScope } from '../context/request-context';
import { UnitOfWork } from './unit-of-work';

const NO_TRANSACTION = 'core:no-transaction';
/** A sync call may touch many rows (a cohort's members); still bounded. */
const INTEGRATION_TIMEOUT_MS = 60_000;

/** For endpoints that must not open a transaction, such as /health. */
export const NoTransaction = () => SetMetadata(NO_TRANSACTION, true);

/** What the auth guard (S-010) puts on the request once it has checked the profile. */
export interface ScopedRequest {
  coreScope?: DataScope;
  /** The integration server key was checked: system mode for coreScope.tenantId. */
  coreSystem?: boolean;
}

/** Runs every request handler inside one unit of work scoped to the checked profile. */
@Injectable()
export class TransactionInterceptor implements NestInterceptor {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skip = this.reflector.getAllAndOverride<boolean>(NO_TRANSACTION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip || context.getType() !== 'http') return next.handle();

    const request = context.switchToHttp().getRequest<ScopedRequest>();
    const scope = request.coreScope ?? {};
    const handle = () => lastValueFrom(next.handle(), { defaultValue: undefined });
    if (request.coreSystem && scope.tenantId) {
      return from(
        this.uow.openSystem(scope.tenantId, handle, { timeoutMs: INTEGRATION_TIMEOUT_MS }),
      );
    }
    return from(this.uow.run(scope, handle));
  }
}
