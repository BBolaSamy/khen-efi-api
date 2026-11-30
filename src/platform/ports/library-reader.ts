/**
 * Port: the books each profile finished in a time range, for the points board (S-086).
 * Implemented by library; supervision, which may not import library, resolves it at runtime.
 * Counts only.
 */
export interface LibraryReader {
  /** Books finished at or after `from` and before `to`, by profile (system work). */
  finishedBetween(profileIds: string[], from: Date, to: Date): Promise<Map<string, number>>;
}

export const LIBRARY_READER = Symbol('LIBRARY_READER');
