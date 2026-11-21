import { Module, Type } from '@nestjs/common';
import { PROFILE_ACCESS } from '../../platform/auth/profile-access';
import { AuthController } from './api/auth.controller';
import { DevProfilesController } from './api/dev-profiles.controller';
import { ProfilesController } from './api/profiles.controller';
import { ExchangeService } from './application/exchange.service';
import { ProfilesService } from './application/profiles.service';
import { SessionService } from './application/session.service';
import { AccountRepository } from './infra/account.repository';
import { FirebaseVerifier } from './infra/firebase-verifier';
import { ProfileRepository } from './infra/profile.repository';
import { SessionRepository } from './infra/session.repository';

/** Development routes exist only outside production: decided when the module loads. */
function controllers(): Type[] {
  const base: Type[] = [AuthController, ProfilesController];
  return process.env.ENVIRONMENT === 'production' ? base : [...base, DevProfilesController];
}

@Module({
  controllers: controllers(),
  providers: [
    SessionService,
    ExchangeService,
    ProfilesService,
    { provide: PROFILE_ACCESS, useExisting: ProfilesService },
    SessionRepository,
    AccountRepository,
    ProfileRepository,
    FirebaseVerifier,
  ],
  exports: [SessionService, ProfilesService, PROFILE_ACCESS],
})
export class IdentityModule {}
