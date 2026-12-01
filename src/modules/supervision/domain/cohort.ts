/** A cohort as the follow-up screens show it. */
export interface CohortRow {
  id: string;
  ref: string;
  name: string;
  kind: string;
  parentRef: string | null;
  studyYear: number | null;
  /** When the Core last stored a change to the cohort. */
  updatedAt: Date;
}
