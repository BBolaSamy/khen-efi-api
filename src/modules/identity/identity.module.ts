import { Module, Type } from '@nestjs/common';
import { ADMIN_ACCESS } from '../../platform/auth/admin-access';
import { PROFILE_ACCESS } from '../../platform/auth/profile-access';
import { AuthController } from './api/auth.controller';
import { ClaimController } from './api/claim.controller';
import { DataDeletionController } from './api/data-deletion.controller';
import { DevProfilesController } from './api/dev-profiles.controller';
import { DevicesController } from './api/devices.controller';
import { JoinController } from './api/join.controller';
import { LinksController } from './api/links.controller';
import { PinController } from './api/pin.controller';
import { ProfilesController } from './api/profiles.controller';
import { ClaimService } from './application/claim.service';
import { DataDeletionService } from './application/data-deletion.service';
import { DevicesService } from './application/devices.service';
import { AccountDeletionService } from './application/account-deletion.service';
import { AccountController } from './api/account.controller';
import { ProfileFactsController } from './api/profile-facts.controller';
import { ProfileFactsService } from './application/profile-facts.service';
import { ProfileFactsRepository } from './infra/profile-facts.repository';
import { EditRequestsService } from './application/edit-requests.service';
import { EditRequestRepository } from './infra/edit-request.repository';
import { EditRequestsController } from './api/edit-requests.controller';
import { ExchangeService } from './application/exchange.service';
import { JoinService } from './application/join.service';
import { LinkReviewService } from './application/link-review.service';
import { LinksService } from './application/links.service';
import { SiblingsService } from './application/siblings.service';
import { PeopleService } from './application/people.service';
import { PhoneHasher } from './application/phone-hasher';
import { PinService } from './application/pin.service';
import { ProvisioningService } from './application/provisioning.service';
import { SystemAdminsService } from './application/system-admins.service';
import { SystemAdminsController } from './api/system-admins.controller';
import { SystemAdminRepository } from './infra/system-admin.repository';
import { ProfilesService } from './application/profiles.service';
import { IdentityService } from './application/identity.service';
import { SessionService } from './application/session.service';
import { AccountRepository } from './infra/account.repository';
import { IdentityAdminCountsRepository } from './infra/admin-counts.repository';
import { AdminPeopleRepository } from './infra/admin-people.repository';
import { ClaimCodeRepository } from './infra/claim-code.repository';
import { DeviceRepository } from './infra/device.repository';
import { FirebaseVerifier } from './infra/firebase-verifier';
import { LinkRequestRepository } from './infra/link-request.repository';
import { ProfileContactRepository } from './infra/profile-contact.repository';
import { PersonRepository } from './infra/person.repository';
import { ProfileRepository } from './infra/profile.repository';
import { SessionRepository } from './infra/session.repository';
import { UnlockRepository } from './infra/unlock.repository';

/** Development routes exist only outside production: decided when the module loads. */
function controllers(): Type[] {
  const base: Type[] = [
    AuthController,
    SystemAdminsController,
    ProfilesController,
    JoinController,
    ClaimController,
    DataDeletionController,
    LinksController,
    PinController,
    DevicesController,
    EditRequestsController,
    AccountController,
    ProfileFactsController,
  ];
  return process.env.ENVIRONMENT === 'production' ? base : [...base, DevProfilesController];
}

@Module({
  controllers: controllers(),
  providers: [
    SystemAdminsService,
    SystemAdminRepository,
    IdentityAdminCountsRepository,
    AdminPeopleRepository,
    IdentityService,
    SessionService,
    ExchangeService,
    ProfilesService,
    PhoneHasher,
    PeopleService,
    PersonRepository,
    ProvisioningService,
    JoinService,
    SiblingsService,
    ClaimService,
    ClaimCodeRepository,
    DataDeletionService,
    LinksService,
    LinkReviewService,
    LinkRequestRepository,
    ProfileContactRepository,
    EditRequestsService,
    AccountDeletionService,
    ProfileFactsService,
    ProfileFactsRepository,
    EditRequestRepository,
    PinService,
    DevicesService,
    DeviceRepository,
    UnlockRepository,
    { provide: PROFILE_ACCESS, useExisting: ProfilesService },
    { provide: ADMIN_ACCESS, useExisting: SystemAdminsService },
    SessionRepository,
    AccountRepository,
    ProfileRepository,
    FirebaseVerifier,
  ],
  // One service for other modules (design section 4); the ports are platform's contracts.
  exports: [IdentityService, PROFILE_ACCESS, ADMIN_ACCESS],
})
export class IdentityModule {}
