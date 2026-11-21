import { Controller, ExecutionContext, Get } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AppConfig } from '../config/config';
import { CoreError } from '../errors/core-error';
import { AccessTokens } from './access-token';
import { AuthGuard } from './auth.guard';
import type { AuthRequest } from './auth-request';
import { Public, RequireScopes } from './decorators';

@Controller()
class Sample {
  @Public() @Get() open(): void {}
  @Get() closed(): void {}
  @RequireScopes('supervision') @Get() supervised(): void {}
}

const tokens = new AccessTokens({
  authTokenSecret: 'guard-test-secret-0123456789abcdefghij',
} as AppConfig);
const guard = new AuthGuard(tokens, new Reflector());

function contextFor(handler: keyof Sample, request: Partial<AuthRequest>): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => Sample.prototype[handler],
    getClass: () => Sample,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

const bearer = async (scopes: string[]) =>
  `Bearer ${await tokens.sign({ accountId: 'acc', clientApp: 'makhdoum-app', scopes, sessionId: 'sid' })}`;

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as CoreError).code;
  }
}

describe('AuthGuard', () => {
  it('lets public routes through without a token', async () => {
    await expect(guard.canActivate(contextFor('open', { headers: {} }))).resolves.toBe(true);
  });

  it('refuses a route without a bearer token', async () => {
    expect(await codeOf(guard.canActivate(contextFor('closed', { headers: {} })))).toBe(
      'unauthenticated',
    );
    expect(
      await codeOf(
        guard.canActivate(contextFor('closed', { headers: { authorization: 'Basic abc' } })),
      ),
    ).toBe('unauthenticated');
  });

  it('accepts a valid token and records the caller and its data scope', async () => {
    const request: Partial<AuthRequest> = {
      headers: { authorization: await bearer(['notebook']) },
    };
    await expect(guard.canActivate(contextFor('closed', request))).resolves.toBe(true);
    expect(request.auth).toMatchObject({ accountId: 'acc', clientApp: 'makhdoum-app' });
    expect(request.coreScope).toEqual({ accountId: 'acc' });
  });

  it('restricts a scoped route to client apps holding the scope', async () => {
    const without = { headers: { authorization: await bearer(['notebook']) } };
    expect(await codeOf(guard.canActivate(contextFor('supervised', without)))).toBe('forbidden');
    const withScope = { headers: { authorization: await bearer(['supervision']) } };
    await expect(guard.canActivate(contextFor('supervised', withScope))).resolves.toBe(true);
  });
});
