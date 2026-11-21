// The only file other modules may import.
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
export { MedalsService } from './application/medals.service';
export { TreeReminder, TREE_REMINDER } from './application/tree-reminder';
export type { ClosedDays, LevelChange, ProgressSummary } from './application/progress.service';
