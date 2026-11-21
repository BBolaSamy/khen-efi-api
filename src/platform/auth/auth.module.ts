import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessTokens } from './access-token';
import { AuthGuard } from './auth.guard';
import { ClientApps } from './client-apps';

@Global()
@Module({
  providers: [AccessTokens, ClientApps, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AccessTokens, ClientApps],
})
export class AuthModule {}
