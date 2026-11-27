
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
