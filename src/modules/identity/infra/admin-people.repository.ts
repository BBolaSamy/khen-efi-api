import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';

export interface AdminPersonRow {
  profileId: string;
  personRef: string | null;
  name: string;
  createdAt: Date;
  /** When the first of the accounts that open it now opened it; null: no account does. */
  linkedAt: Date | null;
  accounts: number;
}

export interface AdminPeopleQuery {
  /** Part of the name, as typed. */
  q?: string;
  linked?: boolean;
  /** Only these profiles (another module's filter, such as the stage); null: all. */
  onlyIds: string[] | null;
  /** Keyset: the last row of the page before. */
  after?: { name: string; profileId: string };
  limit: number;
}

/**
 * The dashboard's people list (S-102): the church's active profiles with the name Church
 * Admin holds and how many accounts open each. No birth date, phone or contact is read.
 * Sorted by name (byte order, so pages never overlap), then id. Runs in system mode.
 */
@Injectable()
export class AdminPeopleRepository {
  constructor(private readonly db: Db) {}

  async page(
    tenantId: string,
    query: AdminPeopleQuery,
  ): Promise<{ rows: AdminPersonRow[]; total: number }> {
    if (query.onlyIds !== null && query.onlyIds.length === 0) return { rows: [], total: 0 };
    const where = [Prisma.sql`p.tenant_id = ${tenantId}::uuid`, Prisma.sql`p.state = 'active'`];
    if (query.q) {
      const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push(Prisma.sql`p.display_name ILIKE ${like}`);
    }
    if (query.onlyIds) where.push(Prisma.sql`p.id = ANY(${query.onlyIds}::uuid[])`);
    const having =
      query.linked === undefined
        ? Prisma.empty
        : query.linked
          ? Prisma.sql`HAVING count(ap.account_id) > 0`
          : Prisma.sql`HAVING count(ap.account_id) = 0`;
    const base = Prisma.sql`
      SELECT p.id::text AS profile_id, p.person_ref, p.display_name, p.created_at,
             min(ap.created_at) AS linked_at, count(ap.account_id)::int AS accounts
        FROM profile p
        LEFT JOIN account_profile ap ON ap.profile_id = p.id
       WHERE ${Prisma.join(where, ' AND ')}
       GROUP BY p.id
       ${having}`;
    const after = query.after
      ? Prisma.sql`WHERE (display_name COLLATE "C", profile_id) > (${query.after.name} COLLATE "C", ${query.after.profileId})`
      : Prisma.empty;
    const tx = this.db.client;
    const rows = await tx.$queryRaw<
      {
        profile_id: string;
        person_ref: string | null;
        display_name: string;
        created_at: Date;
        linked_at: Date | null;
        accounts: number;
      }[]
    >`SELECT * FROM (${base}) people ${after}
       ORDER BY display_name COLLATE "C", profile_id
       LIMIT ${query.limit}`;
    const [count] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM (${base}) people`;
    return {
      rows: rows.map((r) => ({
        profileId: r.profile_id,
        personRef: r.person_ref,
        name: r.display_name,
        createdAt: r.created_at,
        linkedAt: r.linked_at,
        accounts: r.accounts,
      })),
      total: count?.n ?? 0,
    };
  }
}
