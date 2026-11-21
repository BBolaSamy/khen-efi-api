// The only file other modules may import.
export { IdentityModule } from './identity.module';
export { SessionService } from './application/session.service';
export type { SessionTokens } from './application/session.service';
export { ProfilesService, DEV_TENANT_ID } from './application/profiles.service';
export type {
  CohortMembers,
  Eraser,
  DataProbe,
  FacetProvider,
  ProfileCreatedHook,
  ProfileRef,
  ProfileSummary,
} from './application/profiles.service';
export { STAGES } from './domain/profile';
export { PhoneHasher } from './application/phone-hasher';
export { PeopleService } from './application/people.service';
export type { PersonUpsert } from './application/people.service';
export type { MemberFacts } from './infra/person.repository';
export { ProvisioningService, CHURCH_ADMIN_APP } from './application/provisioning.service';
export { PHONE_RELATIONS } from './domain/person';
export type { PersonRecord, PhoneRelation } from './domain/person';
export { DevicesService } from './application/devices.service';
export { isArabicName, nameWords, normalizeName, normalizePhone } from './domain/normalize';
export { IsArabicName } from './api/arabic-name.validator';
export { match, matchingNames, wordsMatch } from './domain/matching';
export type { Candidate, MatchResult, Tier, TypedEntry } from './domain/matching';
export type { ProfileFacet, Stage } from './domain/profile';
export { LinkRejected, LinkRequested, ProfileLinked } from './events';
export { LinkReviewService } from './application/link-review.service';
export { CLASS_INVITE } from './application/join.service';
export type { HeldPerson, LinkRequestView } from './application/link-review.service';
