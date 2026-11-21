import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { logger } from '../../../platform/logging/logger';
import { captureError } from '../../../platform/logging/sentry';
import { comparePage, HeldRef } from '../domain/sync';
import { ReconcileRepository } from '../infra/reconcile.repository';
import type { SyncKind } from '../infra/sync-state.repository';

export interface ReconcilePage {
  runId: string;
  kind: SyncKind;
  items: HeldRef[];
  lastPage: boolean;
  /** This run checks after the missing and stale records were sent again. */
  afterResend: boolean;
}

export interface ReconcileAnswer {
  missing: string[];
  stale: string[];
  /** Last page only: refs the Core holds that Church Admin did not send. */
  extra: string[] | null;
  done: boolean;
}

/**
 * The nightly reconciliation (design section 12): Church Admin sends every ref and its
 * updated_at; the Core answers what to send again. A difference left after the resend
 * is an alert. Runs in the integration request (system mode for the key's church).
 */
@Injectable()
export class ReconcileService {
  constructor(private readonly repo: ReconcileRepository) {}

  async page(tenantId: string, page: ReconcilePage, now = new Date()): Promise<ReconcileAnswer> {
    const run = await this.repo.run(page.runId);
    if (run && (run.kind !== page.kind || run.finishedAt)) {
      throw new CoreError('conflict', 'This run is finished or belongs to another kind');
    }
    if (!run) await this.repo.start(tenantId, page.runId, page.kind, page.afterResend);

    const refs = page.items.map((i) => i.ref);
    const accepted = await this.repo.accepted(tenantId, page.kind, refs);
    const { missing, stale } = comparePage(page.items, accepted);
    await this.repo.addPage(tenantId, page.runId, refs, {
      missing: missing.length,
      stale: stale.length,
    });
    if (!page.lastPage) return { missing, stale, extra: null, done: false };

    const extra = await this.repo.extra(tenantId, page.kind, page.runId);
    const finished = await this.repo.finish(page.runId, extra.length, now);
    const left = finished.missing + finished.stale + finished.extra;
    logger.info(
      {
        run_id: page.runId,
        kind: page.kind,
        sent: finished.sent,
        missing: finished.missing,
        stale: finished.stale,
        extra: finished.extra,
      },
      'reconciliation finished',
    );
    if (finished.afterResend && left > 0) {
      const error = new Error(
        `reconciliation: ${left} ${page.kind} differences remain after the resend`,
      );
      logger.error(
        { run_id: page.runId, kind: page.kind, left },
        'reconciliation: differences remain after the resend',
      );
      captureError(error, { job: 'reconcile', kind: page.kind });
    }
    return { missing, stale, extra, done: true };
  }

  /** How many of each record the Core holds, to compare with Church Admin (S-055). */
  async counts(tenantId: string): Promise<Record<SyncKind, number>> {
    return this.repo.counts(tenantId);
  }
}
