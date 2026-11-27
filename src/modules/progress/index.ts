// The only file other modules may import: the module, its one service (design section 5),
// its events, and the types other modules need.
export { ProgressModule } from './progress.module';
export { ProgressService } from './application/progress.service';
export type {
  HistoryDay,
  MarkedDay,
  ProgressRules,
  ProgressSnapshot,
  TreeView,
} from './application/progress.service';
export type { ProgressState } from './domain/progress-state';
export type { StreakState } from './domain/streak';
export type { LevelConfig, LevelPosition } from './domain/levels';
export { DayClosed, LevelUp, MedalAwarded } from './events';
export type { ClosedDays, LevelChange, ProgressSummary } from './application/progress.service';
export type { MedalView } from './application/medals.service';
