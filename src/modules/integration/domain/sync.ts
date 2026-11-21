import type { Stage } from '../../identity';

/**
 * The stage a study year opens until a membership in a service says otherwise (S-052).
 * Assumed numbering (docs/assumptions.md): 1-6 primary, 7-9 prep, 10-12 secondary,
 * 13-18 university. Anything else, or none, opens no stage.
 */
export function stageForStudyYear(studyYear: number | null): Stage | null {
  if (studyYear === null || !Number.isInteger(studyYear)) return null;
  if (studyYear >= 1 && studyYear <= 6) return 'primary';
  if (studyYear >= 7 && studyYear <= 9) return 'prep';
  if (studyYear >= 10 && studyYear <= 12) return 'secondary';
  if (studyYear >= 13 && studyYear <= 18) return 'university';
  return null;
}

/**
 * A record is applied only when it is newer than the last one accepted. The same
 * updated_at again (a retry) changes nothing, and an older one arrived late.
 */
export function isNewer(incoming: Date, stored: Date | null): boolean {
  return stored === null || incoming.getTime() > stored.getTime();
}

/** What Church Admin holds for one record: its ref and last change. */
export interface HeldRef {
  ref: string;
  updatedAt: Date;
}

/**
 * One page of the reconciliation: refs the Core has never accepted (missing), and refs it
 * holds at an older updated_at than Church Admin (stale). Both should be sent again.
 */
export function comparePage(
  sent: readonly HeldRef[],
  accepted: ReadonlyMap<string, Date>,
): { missing: string[]; stale: string[] } {
  const missing: string[] = [];
  const stale: string[] = [];
  for (const { ref, updatedAt } of sent) {
    const ours = accepted.get(ref);
    if (ours === undefined) missing.push(ref);
    else if (ours.getTime() < updatedAt.getTime()) stale.push(ref);
  }
  return { missing, stale };
}
