import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { FEATURE_KEY } from '../../../platform/auth/decorators';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { FeaturesService } from '../application/features.service';

/**
 * Registered for the whole service, after the auth guard: a route that declares a feature
 * key, on a profile for which that feature is off, answers 403 feature_disabled.
 */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly uow: UnitOfWork,
    private readonly features: FeaturesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const key = this.reflector.getAllAndOverride<string>(FEATURE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!key) return true;
    const scope = context.switchToHttp().getRequest<AuthRequest>().coreScope;
    if (!scope?.profileId || !scope.tenantId) return true;
    const ref = { profileId: scope.profileId, tenantId: scope.tenantId };
    const on = await this.uow.run(scope, () => this.features.isOn(ref, key));
    if (!on) throw new CoreError('feature_disabled', `The feature ${key} is off for this profile`);
    return true;
  }
}
