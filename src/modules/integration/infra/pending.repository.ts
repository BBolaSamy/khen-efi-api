import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';

export type PendingKind = 'user' | 'assignment' | 'sacraments';
export type WaitsKind = 'person' | 'cohort';

export interface PendingRow {
  kind: PendingKind;
  ref: string;
  body: Prisma.JsonValue;
  updatedAt: Date;
}

/** pending_record: records waiting for the person or cohort they point to. */
@Injectable()
export class PendingRepository {
  constructor(private readonly db: Db) {}

  async keep(input: {
    tenantId: string;
    kind: PendingKind;
    ref: string;
    waitsKind: WaitsKind;
    waitsRef: string;
    body: Prisma.InputJsonValue;
    updatedAt: Date;
  }): Promise<void> {
    const { tenantId, kind, ref, ...rest } = input;
    await this.db.client.pendingRecord.upsert({
      where: { tenantId_kind_ref: { tenantId, kind, ref } },
      update: { ...rest, receivedAt: new Date() },
      create: input,
    });
  }

  async find(tenantId: string, kind: PendingKind, ref: string): Promise<PendingRow | null> {
    const r = await this.db.client.pendingRecord.findUnique({
      where: { tenantId_kind_ref: { tenantId, kind, ref } },
    });
    return r
      ? { kind: r.kind as PendingKind, ref: r.ref, body: r.body, updatedAt: r.updatedAt }
      : null;
  }

  async drop(tenantId: string, kind: PendingKind, ref: string): Promise<void> {
    await this.db.client.pendingRecord.deleteMany({ where: { tenantId, kind, ref } });
  }

  /** Records waiting for this person or cohort, oldest first. */
  async waitingFor(
    tenantId: string,
    waitsKind: WaitsKind,
    waitsRef: string,
  ): Promise<PendingRow[]> {
    const rows = await this.db.client.pendingRecord.findMany({
      where: { tenantId, waitsKind, waitsRef },
      orderBy: [{ updatedAt: 'asc' }, { ref: 'asc' }],
    });
    return rows.map((r) => ({
      kind: r.kind as PendingKind,
      ref: r.ref,
      body: r.body,
      updatedAt: r.updatedAt,
    }));
  }
}
