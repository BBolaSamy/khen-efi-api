import { Controller, ExecutionContext, Get } from '@nestjs/common';
import { ModuleRef, Reflector } from '@nestjs/core';
import type { UnitOfWork } from '../database/unit-of-work';
import type { AppConfig } from '../config/config';
import { CoreError } from '../errors/core-error';
import { AccessTokens } from './access-token';
import { AuthGuard } from './auth.guard';
import type { AuthRequest } from './auth-request';
import { AllowLockedProfile, IntegrationRoute, Public, RequireScopes } from './decorators';

@Controller()
class Sample {
  @Public() @Get() open(): void {}
  @Get() closed(): void {}
  @RequireScopes('supervision') @Get() supervised(): void {}
  @AllowLockedProfile() @Get() unlock(): void {}
  @IntegrationRoute() @Get() sync(): void {}
}

const INTEGRATION_KEY = 'integration-test-key-0123456789abcdef';
const CHURCH = '0193a000-0000-7000-8000-00000000c0de';

const tokens = new AccessTokens({
  authTokenSecret: 'guard-test-secret-0123456789abcdefghij',
} as AppConfig);
const grants = new Map([
  ['0193a000-0000-7000-8000-0000000000aa', { tenantId: 't1', role: 'self', locked: false }],
  ['0193a000-0000-7000-8000-0000000000cc', { tenantId: 't1', role: 'guardian', locked: true }],
]);
const access = {
  grant: (_acc: string, profileId: string) => Promise.resolve(grants.get(profileId) ?? null),
};
const uow = { run: (_scope: unknown, fn: () => Promise<unknown>) => fn() } as unknown as UnitOfWork;
const moduleRef = { get: () => access } as unknown as ModuleRef;
const config = { integrationApiKey: INTEGRATION_KEY, integrationTenantId: CHURCH } as AppConfig;
const guard = new AuthGuard(tokens, new Reflector(), uow, moduleRef, config);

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
  describe('integration routes', () => {
    it('accept the server key and run in system mode for its church', async () => {
      const request: Partial<AuthRequest> = { headers: { 'x-integration-key': INTEGRATION_KEY } };
      await expect(guard.canActivate(contextFor('sync', request))).resolves.toBe(true);
      expect(request.coreScope).toEqual({ tenantId: CHURCH });
      expect(request.coreSystem).toBe(true);
    });

    it('refuse a wrong key, no key, and a user session', async () => {
      const wrong = { headers: { 'x-integration-key': `${INTEGRATION_KEY}x` } };
      expect(await codeOf(guard.canActivate(contextFor('sync', wrong)))).toBe('unauthenticated');
      expect(await codeOf(guard.canActivate(contextFor('sync', { headers: {} })))).toBe(
        'unauthenticated',
      );
      const user = { headers: { authorization: await bearer(['notebook']) } };
      expect(await codeOf(guard.canActivate(contextFor('sync', user)))).toBe('unauthenticated');
    });

    it('refuse everything when the service has no key configured', async () => {
      const bare = new AuthGuard(tokens, new Reflector(), uow, moduleRef, {} as AppConfig);
      const request = { headers: { 'x-integration-key': INTEGRATION_KEY } };
      expect(await codeOf(bare.canActivate(contextFor('sync', request)))).toBe('unauthenticated');
    });

    it('a user route never accepts the server key', async () => {
      const request = { headers: { 'x-integration-key': INTEGRATION_KEY } };
      expect(await codeOf(guard.canActivate(contextFor('closed', request)))).toBe(
        'unauthenticated',
      );
    });
  });

  it('opens a linked profile and scopes the request to its tenant and profile', async () => {
    const request: Partial<AuthRequest> = {
      headers: { authorization: await bearer(['notebook']) },
      params: { profileId: '0193a000-0000-7000-8000-0000000000aa' },
    };
    await expect(guard.canActivate(contextFor('closed', request))).resolves.toBe(true);
    expect(request.coreScope).toEqual({
      accountId: 'acc',
      tenantId: 't1',
      profileId: '0193a000-0000-7000-8000-0000000000aa',
    });
  });

  it('refuses a profile locked by its PIN, except on routes that allow it', async () => {
    const headers = { authorization: await bearer(['notebook']) };
    const locked = { headers, params: { profileId: '0193a000-0000-7000-8000-0000000000cc' } };
    expect(await codeOf(guard.canActivate(contextFor('closed', locked)))).toBe('profile_locked');
    await expect(guard.canActivate(contextFor('unlock', locked))).resolves.toBe(true);
  });

  it('refuses a profile the account is not linked to, and a malformed profile id', async () => {
    const headers = { authorization: await bearer(['notebook']) };
    const other = { headers, params: { profileId: '0193a000-0000-7000-8000-0000000000bb' } };
    expect(await codeOf(guard.canActivate(contextFor('closed', other)))).toBe('forbidden');
    const junk = { headers, params: { profileId: 'not-a-uuid' } };
    expect(await codeOf(guard.canActivate(contextFor('closed', junk)))).toBe('not_found');
  });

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
