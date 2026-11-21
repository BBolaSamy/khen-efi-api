/**
 * The first migration from Church Admin (S-055): an export goes through the same endpoints as
 * the live sync, in the order of design section 12. Used by the CLI script and by its test.
 */
export interface ChurchAdminExport {
  cohorts: ({ ref: string } & Record<string, unknown>)[];
  people: ({ ref: string } & Record<string, unknown>)[];
  users: ({ uid: string } & Record<string, unknown>)[];
  memberships: ({ ref: string } & Record<string, unknown>)[];
  assignments: ({ ref: string } & Record<string, unknown>)[];
}

/** Sends one PUT and returns its HTTP status. */
export type Send = (path: string, body: object) => Promise<number>;

export interface ImportReport {
  sent: number;
  /** Status codes other than 200 and 202, by path. */
  failed: { path: string; status: number }[];
}

export async function importExport(data: ChurchAdminExport, send: Send): Promise<ImportReport> {
  const steps: [string, { ref?: string; uid?: string } & Record<string, unknown>][] = [
    ...data.cohorts.map((c) => [`cohorts/${c.ref}`, c] as [string, typeof c]),
    ...data.people.map((p) => [`people/${p.ref}`, p] as [string, typeof p]),
    ...data.users.map((u) => [`users/${u.uid}`, u] as [string, typeof u]),
    ...data.memberships.map((m) => [`assignments/${m.ref}`, m] as [string, typeof m]),
    ...data.assignments.map((a) => [`assignments/${a.ref}`, a] as [string, typeof a]),
  ];
  const report: ImportReport = { sent: 0, failed: [] };
  for (const [path, record] of steps) {
    const body = Object.fromEntries(
      Object.entries(record).filter(([key]) => key !== 'ref' && key !== 'uid'),
    );
    const status = await send(path, body);
    report.sent += 1;
    if (status !== 200 && status !== 202) report.failed.push({ path, status });
  }
  return report;
}
