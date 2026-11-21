import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ModuleRef, Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config/config';
import { UnitOfWork } from '../database/unit-of-work';
import { RateLimiter } from '../rate-limit/rate-limiter';
import { CoreError } from '../errors/core-error';
import { AccessTokens } from './access-token';
import type { AuthRequest } from './auth-request';
import {
  ALLOW_LOCKED_PROFILE,
  INTEGRATION_ROUTE,
  PUBLIC_ROUTE,
  REQUIRED_SCOPES,
} from './decorators';
import { PROFILE_ACCESS, PROFILE_PARAM, ProfileAccess } from './profile-access';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global guard. Every route needs a valid Core access token unless marked @Public().
 * An expired token answers 401 token_expired so the app refreshes and retries once.
 * A route with :profileId opens that profile only if the account is linked to it; the
 * request then runs with that tenant and profile set for row-level security.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private access?: ProfileAccess;

  constructor(
    private readonly tokens: AccessTokens,
    private readonly reflector: Reflector,
    private readonly uow: UnitOfWork,
    private readonly moduleRef: ModuleRef,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly limiter?: RateLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthRequest>();
    if (this.reflector.getAllAndOverride<boolean>(INTEGRATION_ROUTE, targets)) {
      return this.integration(request);
    }
    const header = request.headers.authorization ?? '';
    const match = /^Bearer (\S+)$/.exec(header);
    if (!match?.[1]) throw new CoreError('unauthenticated');

    const claims = await this.tokens.verify(match[1]);
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_SCOPES, targets) ?? [];
    if (!required.every((scope) => claims.scopes.includes(scope))) {
      throw new CoreError('forbidden', 'This client app may not call this route');
    }

    request.auth = claims;
    request.coreScope = { accountId: claims.accountId };

    const profileId = (request.params as Record<string, string> | undefined)?.[PROFILE_PARAM];
    if (profileId !== undefined) {
      if (!UUID.test(profileId)) throw new CoreError('not_found', 'Unknown profile');
      const grant = await this.uow.run({ accountId: claims.accountId }, () =>
        this.profileAccess().grant(claims.accountId, profileId, claims.sessionId),
      );
      if (!grant) throw new CoreError('forbidden', 'This account may not open this profile');
      // A PIN protects the profile from everyone on the account, guardians included.
      const allowLocked = this.reflector.getAllAndOverride<boolean>(ALLOW_LOCKED_PROFILE, targets);
      if (grant.locked && !allowLocked) throw new CoreError('profile_locked');
      request.coreScope = { accountId: claims.accountId, tenantId: grant.tenantId, profileId };
    }
    return true;
  }

  /** The server key of Church Admin's backend: system mode for its church, nothing else. */
  private integration(request: AuthRequest): boolean {
    const { integrationApiKey: key, integrationTenantId: tenantId } = this.config;
    const sent = request.headers['x-integration-key'];
    if (!key || !tenantId || typeof sent !== 'string' || !sameSecret(sent, key)) {
      throw new CoreError('unauthenticated', 'A valid integration key is required');
    }
    this.limiter?.consume(
      `integration:${tenantId}`,
      this.config.rateLimits.integration_per_minute,
      60_000,
    );
    request.coreScope = { tenantId };
    request.coreSystem = true;
    return true;
  }

  private profileAccess(): ProfileAccess {
    this.access ??= this.moduleRef.get<ProfileAccess>(PROFILE_ACCESS, { strict: false });
    return this.access;
  }
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
