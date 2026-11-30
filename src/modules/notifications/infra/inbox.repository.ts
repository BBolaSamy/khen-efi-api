import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';

import type { InboxRecord } from '../domain/inbox';

export type { InboxRecord };

type Row = Prisma.InboxItemGetPayload<object>;

const toRecord = (r: Row): InboxRecord => ({
  id: r.id,
  profileId: r.profileId,
  kind: r.kind,
  title: r.title,
  body: r.body,
  data: r.data as Record<string, string>,
  createdAt: r.createdAt,
  readAt: r.readAt,
});

/** inbox_item: one profile at a time under RLS. */
@Injectable()
export class InboxRepository {
  constructor(private readonly db: Db) {}

  /** Writes an item; null when the dedupe key was already used for this profile. */
  async add(input: {
    tenantId: string;
    profileId: string;
    kind: string;
    title: string;
    body: string;
    data: Record<string, string>;
    dedupeKey: string | null;
  }): Promise<InboxRecord | null> {
    const [row] = await this.db.client.$queryRaw<Row[]>`
      INSERT INTO inbox_item (tenant_id, profile_id, kind, title, body, data, dedupe_key)
      VALUES (${input.tenantId}::uuid, ${input.profileId}::uuid, ${input.kind}, ${input.title},
              ${input.body}, ${JSON.stringify(input.data)}::jsonb, ${input.dedupeKey})
      ON CONFLICT (profile_id, dedupe_key) DO NOTHING
      RETURNING id, tenant_id AS "tenantId", profile_id AS "profileId", kind, title, body, data,
                dedupe_key AS "dedupeKey", created_at AS "createdAt", read_at AS "readAt"`;
    return row ? toRecord(row) : null;
  }

  async find(id: string): Promise<InboxRecord | null> {
    const row = await this.db.client.inboxItem.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  }

  async findByDedupeKey(profileId: string, dedupeKey: string): Promise<InboxRecord | null> {
    const row = await this.db.client.inboxItem.findUnique({
      where: { profileId_dedupeKey: { profileId, dedupeKey } },
    });
    return row ? toRecord(row) : null;
  }

  async update(id: string, body: string, data: Record<string, string>): Promise<void> {
    await this.db.client.inboxItem.update({ where: { id }, data: { body, data } });
  }

  /** How many of the profile's notifications are not read yet (the bell's counter). */
  async unreadCount(profileId: string): Promise<number> {
    return this.db.client.inboxItem.count({ where: { profileId, readAt: null } });
  }

  /** Newest first, `limit` items older than the cursor (an item id, time-ordered). */
  async page(profileId: string, limit: number, before: string | null): Promise<InboxRecord[]> {
    const rows = await this.db.client.inboxItem.findMany({
      where: { profileId, ...(before ? { id: { lt: before } } : {}) },
      orderBy: { id: 'desc' },
      take: limit,
    });
    return rows.map(toRecord);
  }

  async markRead(profileId: string, id: string, at: Date): Promise<InboxRecord | null> {
    await this.db.client.inboxItem.updateMany({
      where: { id, profileId, readAt: null },
      data: { readAt: at },
    });
    const row = await this.db.client.inboxItem.findFirst({ where: { id, profileId } });
    return row ? toRecord(row) : null;
  }

  async eraseAll(profileId: string): Promise<number> {
    return (await this.db.client.inboxItem.deleteMany({ where: { profileId } })).count;
  }
}
