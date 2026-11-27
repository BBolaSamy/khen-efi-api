// The only file other modules may import: the module, its one service (design section 5),
// its events, and the types other modules need.
export { SupervisionModule } from './supervision.module';
export { SupervisionService } from './application/supervision.service';
export type {
  ChurchAdminCaller,
  CohortKind,
  CohortRecord,
  ServantAssignment,
} from './application/supervision.service';
export { PERMISSIONS } from './domain/follow';
export type { Action, Permission } from './domain/follow';
export { EncouragementRequested } from './events';
