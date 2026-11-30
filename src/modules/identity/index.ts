// The only file other modules may import: the module, its one service, its events, and the
// types and constants other modules need to call it (design section 5).
export { IdentityModule } from './identity.module';
export { IdentityService } from './application/identity.service';
export { DEV_TENANT_ID } from './application/profiles.service';
export type { ProfileRef } from './application/profiles.service';
export type { ProfileFacet, Stage } from './domain/profile';
export { stageForStudyYear } from './domain/profile';
export type { PersonRecord } from './domain/person';
export type { LinkRequestView } from './application/link-review.service';
export { CLASS_INVITE } from './application/join.service';
export { CORE_REF_PREFIX } from './application/link-review.service';
export {
  EditDecided,
  EditRequested,
  LinkRejected,
  LinkRequested,
  ProfileJoinedClass,
  ProfileLinked,
  ProfileUnlinked,
} from './events';
export type { EditRequestView } from './application/edit-requests.service';
export type { EditValues } from './domain/edit-request';
