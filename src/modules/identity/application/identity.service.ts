import { Injectable } from '@nestjs/common';
import { DevicesService } from './devices.service';
import { EditRequestsService } from './edit-requests.service';
import { LinkReviewService } from './link-review.service';
import { AccountRepository } from '../infra/account.repository';
import { IdentityAdminCountsRepository, IdentityCounts } from '../infra/admin-counts.repository';
import { SystemAdminsService } from './system-admins.service';
import { AdminPeopleQuery, AdminPeopleRepository } from '../infra/admin-people.repository';
import { PersonRepository } from '../infra/person.repository';
import { ProfileFactsService } from './profile-facts.service';
import { ProfileContactRepository } from '../infra/profile-contact.repository';
import { PeopleService } from './people.service';
import { ProfilesService } from './profiles.service';
import { ProvisioningService } from './provisioning.service';

type Args<S, K extends keyof S> = S[K] extends (...args: infer A) => unknown ? A : never;

/**
 * The one service identity exports (design sections 4 and 5). Other modules reach accounts,
 * profiles, people synced from Church Admin, link requests and devices through it only; the
 * services behind it stay inside the module.
 */
@Injectable()
export class IdentityService {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly people: PeopleService,
    private readonly provisioning: ProvisioningService,
    private readonly linkReview: LinkReviewService,
    private readonly devices: DevicesService,
    private readonly contacts: ProfileContactRepository,
    private readonly edits: EditRequestsService,
    private readonly persons: PersonRepository,
    private readonly accounts: AccountRepository,
    private readonly factsService: ProfileFactsService,
    private readonly adminCountsRepo: IdentityAdminCountsRepository,
    private readonly adminPeopleRepo: AdminPeopleRepository,
    private readonly systemAdmins: SystemAdminsService,
  ) {}

  /**
   * The server command (S-106): an invite link to the dashboard, for the first owner or one
   * who lost his password. Nobody signed in makes it, so it lasts 24 hours.
   */
  systemAdminInvite(email: string, role: 'owner' | 'admin') {
    return this.systemAdmins.createInvite(null, email, role);
  }

  /** The dashboard (S-102): a page of the church's people, name and links only. */
  adminPeople(tenantId: string, query: AdminPeopleQuery) {
    return this.adminPeopleRepo.page(tenantId, query);
  }

  /** The dashboard (S-101): accounts, profiles, sign-ins, joins and link requests, counted. */
  adminCounts(
    tenantId: string,
    from: string,
    to: string,
    since: { day: Date; week: Date; month: Date },
  ): Promise<IdentityCounts> {
    return this.adminCountsRepo.counts(tenantId, from, to, since);
  }

  // Profiles, and what other modules attach to them.

  /**
   * Which of these profiles at least one account opens. A profile nobody opens has no app
   * to read a notification in (system mode: one church).
   */
  openedProfiles(profileIds: string[]) {
    return this.accounts.openedAmong(profileIds);
  }

  /** The profile's first name, for the start of a notification. */
  firstName(...args: Args<ProfilesService, 'firstName'>) {
    return this.profiles.firstName(...args);
  }

  /** Runs when a profile is created (programs enrolls it). */
  onProfileCreated(...args: Args<ProfilesService, 'onProfileCreated'>) {
    return this.profiles.onProfileCreated(...args);
  }

  /** Adds a field to each profile in `GET /v1/profiles` (programs: stage; features: features). */
  registerFacet(...args: Args<ProfilesService, 'registerFacet'>) {
    return this.profiles.registerFacet(...args);
  }

  /** Tells identity whether a profile already holds data (linking at once needs an empty one). */
  registerDataProbe(...args: Args<ProfilesService, 'registerDataProbe'>) {
    return this.profiles.registerDataProbe(...args);
  }

  /** Deletes a module's data of a profile when its owner asks (S-075). */
  registerEraser(...args: Args<ProfilesService, 'registerEraser'>) {
    return this.profiles.registerEraser(...args);
  }

  /** The members of a cohort, for matching limited to a class invite (S-035). */
  registerCohortMembers(...args: Args<ProfilesService, 'registerCohortMembers'>) {
    return this.profiles.registerCohortMembers(...args);
  }

  // People synced from Church Admin.

  ensureTenant(...args: Args<PeopleService, 'ensureTenant'>) {
    return this.people.ensureTenant(...args);
  }

  upsertPerson(...args: Args<PeopleService, 'upsert'>) {
    return this.people.upsert(...args);
  }

  profileIdOf(...args: Args<PeopleService, 'profileIdOf'>) {
    return this.people.profileIdOf(...args);
  }

  personRefOf(...args: Args<PeopleService, 'personRefOf'>) {
    return this.people.personRefOf(...args);
  }

  tenantName(...args: Args<PeopleService, 'tenantName'>) {
    return this.people.tenantName(...args);
  }

  personFacts(...args: Args<PeopleService, 'facts'>) {
    return this.people.facts(...args);
  }

  memberFacts(...args: Args<PeopleService, 'memberFacts'>) {
    return this.people.memberFacts(...args);
  }

  profileNames(...args: Args<PeopleService, 'names'>) {
    return this.people.names(...args);
  }

  accountNames(...args: Args<PeopleService, 'accountNames'>) {
    return this.people.accountNames(...args);
  }

  // Church Admin users (servants and priests).

  provisionUser(...args: Args<ProvisioningService, 'provision'>) {
    return this.provisioning.provision(...args);
  }

  disableUser(...args: Args<ProvisioningService, 'disable'>) {
    return this.provisioning.disable(...args);
  }

  churchAdminUids(...args: Args<ProvisioningService, 'churchAdminUids'>) {
    return this.provisioning.churchAdminUids(...args);
  }

  /** The servant's own profile, from his Church Admin account. */
  selfProfile(...args: Args<LinkReviewService, 'selfProfile'>) {
    return this.linkReview.selfProfile(...args);
  }

  // Link requests, reviewed by the class servant.

  openLinkRequests(...args: Args<LinkReviewService, 'openFor'>) {
    return this.linkReview.openFor(...args);
  }

  linkRequestProfiles(...args: Args<LinkReviewService, 'profilesOf'>) {
    return this.linkReview.profilesOf(...args);
  }

  /** The class a written request was sent to from its link (S-080). */
  linkRequestCohort(...args: Args<LinkReviewService, 'cohortOf'>) {
    return this.linkReview.cohortOf(...args);
  }

  /** Birth date and the numbers a person wrote when joining (S-080), for the servant. */
  contactOf(profileId: string) {
    return this.contacts.card(profileId);
  }

  approveLink(...args: Args<LinkReviewService, 'approve'>) {
    return this.linkReview.approve(...args);
  }

  approveAllHighLinks(...args: Args<LinkReviewService, 'approveAllHigh'>) {
    return this.linkReview.approveAllHigh(...args);
  }

  rejectLink(...args: Args<LinkReviewService, 'reject'>) {
    return this.linkReview.reject(...args);
  }

  /** The people of these school years who use the app, for the points board (S-086). */
  boardMembers(...args: Parameters<PersonRepository['boardMembers']>) {
    return this.persons.boardMembers(...args);
  }

  /** The facts the person set (deacon, married, photo time), for the account screen (S-087). */
  ownFacts(profileId: string) {
    return this.factsService.read(profileId);
  }

  // Edit requests, decided by the class servant (S-083).

  pendingEditRequests(...args: Args<EditRequestsService, 'pendingFor'>) {
    return this.edits.pendingFor(...args);
  }

  editRequestProfile(...args: Args<EditRequestsService, 'profileOf'>) {
    return this.edits.profileOf(...args);
  }

  decideEditRequest(...args: Args<EditRequestsService, 'decide'>) {
    return this.edits.decide(...args);
  }

  approvedEditForChurchAdmin(...args: Args<EditRequestsService, 'approvedForChurchAdmin'>) {
    return this.edits.approvedForChurchAdmin(...args);
  }

  // Devices of the makhdoum app.

  deviceTokensForProfile(...args: Args<DevicesService, 'tokensForProfile'>) {
    return this.devices.tokensForProfile(...args);
  }

  removeDeviceTokens(...args: Args<DevicesService, 'removeTokens'>) {
    return this.devices.removeTokens(...args);
  }
}
