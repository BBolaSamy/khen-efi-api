import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CoreError } from '../errors/core-error';
import { AccessTokens } from './access-token';
import type { AuthRequest } from './auth-request';
import { PUBLIC_ROUTE, REQUIRED_SCOPES } from './decorators';

/**
 * Global guard. Every route needs a valid Core access token unless marked @Public().
 * An expired token answers 401 token_expired so the app refreshes and retries once.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly tokens: AccessTokens,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthRequest>();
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
    return true;
  }
}
