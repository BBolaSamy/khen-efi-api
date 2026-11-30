import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { SyncKind } from './sync-state.repository';

export interface RunRow {
  id: string;
  kind: SyncKind;
  afterResend: boolean;
  finishedAt: Date | null;
  sent: number;
  missing: number;
  stale: number;
  extra: number;
}

/** reconcile_run and reconcile_seen, and the accepted refs of sync_state they compare to. */
@Injectable()
export class ReconcileRepository {
  constructor(private readonly db: Db) {}

  async run(id: string): Promise<RunRow | null> {
    const r = await this.db.client.reconcileRun.findUnique({ where: { id } });
    return r && { ...r, kind: r.kind as SyncKind };
  }

  async start(tenantId: string, id: string, kind: SyncKind, afterResend: boolean): Promise<void> {
    await this.db.client.reconcileRun.create({ data: { id, tenantId, kind, afterResend } });
  }

  async addPage(
    tenantId: string,
    id: string,
    refs: string[],
    counts: { missing: number; stale: number },
  ): Promise<void> {
    const { count } = await this.db.client.reconcileSeen.createMany({
      data: refs.map((ref) => ({ runId: id, tenantId, ref })),
      skipDuplicates: true,
    });
    await this.db.client.reconcileRun.update({
      where: { id },
      data: {
        sent: { increment: count },
        missing: { increment: counts.missing },
        stale: { increment: counts.stale },
      },
    });
  }

  async finish(id: string, extra: number, now: Date): Promise<RunRow> {
    const r = await this.db.client.reconcileRun.update({
      where: { id },
      data: { extra, finishedAt: now },
    });
    return { ...r, kind: r.kind as SyncKind };
  }

  /** updated_at of the accepted records among these refs. */
  async accepted(tenantId: string, kind: SyncKind, refs: string[]): Promise<Map<string, Date>> {
    const rows = await this.db.client.syncState.findMany({
      where: { tenantId, kind, ref: { in: refs } },
      select: { ref: true, updatedAt: true },
    });
    return new Map(rows.map((r) => [r.ref, r.updatedAt]));
  }

  /**
   * Refs the Core holds live that this run was never sent. A record Church Admin deleted with
   * deleted: true is not extra: Church Admin no longer holds it either.
   */
  async extra(tenantId: string, kind: SyncKind, runId: string): Promise<string[]> {
    const rows = await this.db.client.$queryRaw<{ ref: string }[]>`
      SELECT s.ref FROM sync_state s
       WHERE s.tenant_id = ${tenantId}::uuid AND s.kind = ${kind} AND NOT s.deleted
         AND NOT EXISTS (SELECT 1 FROM reconcile_seen r WHERE r.run_id = ${runId}::uuid AND r.ref = s.ref)
       ORDER BY s.ref`;
    return rows.map((r) => r.ref);
  }

  async counts(tenantId: string): Promise<Record<SyncKind, number>> {
    const rows = await this.db.client.syncState.groupBy({
      by: ['kind'],
      where: { tenantId },
      _count: { _all: true },
    });
    const out: Record<SyncKind, number> = { person: 0, user: 0, cohort: 0, assignment: 0 };
    for (const r of rows) out[r.kind as SyncKind] = r._count._all;
    return out;
  }
}
