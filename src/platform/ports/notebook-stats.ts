/**
 * Port: figures about a church's notebook for operations (the restore check, S-078). Notebook
 * owns `day_log` and provides it; platform's integrity report reads through it, so no table
 * of a module is read outside that module.
 */
export interface NotebookStats {
  /** The latest day anyone in the current church marked (YYYY-MM-DD), in system mode. */
  latestDay(tenantId: string): Promise<string | null>;
}

export const NOTEBOOK_STATS = Symbol('NOTEBOOK_STATS');
