import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessTokens } from './access-token';
import { AuthGuard } from './auth.guard';
import { ClientApps } from './client-apps';
import { SignedTokens } from './signed-token';

@Global()
@Module({
  providers: [AccessTokens, ClientApps, SignedTokens, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AccessTokens, ClientApps, SignedTokens],
})
export class AuthModule {}
