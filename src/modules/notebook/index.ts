// The only file other modules may import: the module, its one service (design section 5),
// its events, and the types other modules need.
export { NotebookModule } from './notebook.module';
export { NotebookService } from './application/notebook.service';
export type { CloseReport } from './application/nightly-close';
export type { DayView } from './application/notebook.service';
export { DayMarked, SacramentRecorded } from './events';
