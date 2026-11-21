// The only file other modules may import.
export { IdentityModule } from './identity.module';
export { SessionService } from './application/session.service';
export type { SessionTokens } from './application/session.service';
export { ProfilesService, DEV_TENANT_ID } from './application/profiles.service';
export type {
  FacetProvider,
  ProfileCreatedHook,
  ProfileRef,
  ProfileSummary,
} from './application/profiles.service';
export { STAGES } from './domain/profile';
export type { ProfileFacet, Stage } from './domain/profile';
export { ProfileLinked } from './events';
