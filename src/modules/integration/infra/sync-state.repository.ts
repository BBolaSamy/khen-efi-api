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

  async accept(tenantId: string, kind: SyncKind, ref: string, updatedAt: Date): Promise<void> {
    await this.db.client.syncState.upsert({
      where: { tenantId_kind_ref: { tenantId, kind, ref } },
      update: { updatedAt, receivedAt: new Date() },
      create: { tenantId, kind, ref, updatedAt },
    });
  }
}
