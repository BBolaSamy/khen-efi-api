// The only file other modules may import.
export { ProgramsModule } from './programs.module';
export { ProgramsService } from './application/programs.service';
export type { CurrentEnrollment, ProgramVersion } from './application/programs.service';
export type { PointValues, ProgramDefinition, ProgramItem } from './domain/definition';
export { POINT_DEFAULTS } from './domain/definition';
export { EnrollmentChanged } from './events';
export type { TemplateKind } from './domain/templates';
export { TREE_V5 } from './domain/tree-rules';
export type { TreeStageRule } from './domain/tree-rules';
