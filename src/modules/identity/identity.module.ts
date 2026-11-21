import { Module } from '@nestjs/common';
import { AuthController } from './api/auth.controller';
import { SessionService } from './application/session.service';
import { SessionRepository } from './infra/session.repository';

@Module({
  controllers: [AuthController],
  providers: [SessionService, SessionRepository],
  exports: [SessionService],
})
export class IdentityModule {}
