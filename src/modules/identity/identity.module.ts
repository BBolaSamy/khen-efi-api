import { Module } from '@nestjs/common';
import { AuthController } from './api/auth.controller';
import { ExchangeService } from './application/exchange.service';
import { SessionService } from './application/session.service';
import { AccountRepository } from './infra/account.repository';
import { FirebaseVerifier } from './infra/firebase-verifier';
import { SessionRepository } from './infra/session.repository';

@Module({
  controllers: [AuthController],
  providers: [
    SessionService,
    ExchangeService,
    SessionRepository,
    AccountRepository,
    FirebaseVerifier,
  ],
  exports: [SessionService],
})
export class IdentityModule {}
