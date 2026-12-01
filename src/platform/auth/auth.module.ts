import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessTokens } from './access-token';
import { AdminWork } from './admin-work';
import { AuthGuard } from './auth.guard';
import { ClientApps } from './client-apps';
import { SignedTokens } from './signed-token';

@Global()
@Module({
  providers: [
    AccessTokens,
    AdminWork,
    ClientApps,
    SignedTokens,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AccessTokens, AdminWork, ClientApps, SignedTokens],
})
export class AuthModule {}
