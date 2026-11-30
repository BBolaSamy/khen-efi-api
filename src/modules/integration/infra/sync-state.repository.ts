import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export type SyncKind = 'person' | 'user' | 'cohort' | 'assignment';

/** sync_state: the last accepted updated_at of each record Church Admin sent. */
@Injectable()
export class SyncStateRepository {
  constructor(private readonly db: Db) {}

  async lastAccepted(tenantId: string, kind: SyncKind, ref: string): Promise<Date | null> {
    const row = await this.db.client.syncState.findUnique({
      where: { tenantId_kind_ref: { tenantId, kind, ref } },
      select: { updatedAt: true },
    });
    return row?.updatedAt ?? null;
  }

  /**
   * Accepts a record's version. A deletion (deleted: true) keeps its row, so an older PUT is
   * still refused, and remembers it was a deletion; a newer live version clears that.
   */
  async accept(
    tenantId: string,
    kind: SyncKind,
    ref: string,
    updatedAt: Date,
    deleted = false,
  ): Promise<void> {
    await this.db.client.syncState.upsert({
      where: { tenantId_kind_ref: { tenantId, kind, ref } },
      update: { updatedAt, receivedAt: new Date(), deleted },
      create: { tenantId, kind, ref, updatedAt, deleted },
    });
  }
}
