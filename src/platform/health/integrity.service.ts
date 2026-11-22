import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ADMIN_ACCESS, AdminAccess } from '../auth/admin-access';
import { Db } from '../database/db';
import { SystemWork } from '../database/system-work';
import { UnitOfWork } from '../database/unit-of-work';
import { CoreError } from '../errors/core-error';
import { NOTEBOOK_STATS, NotebookStats } from '../ports/notebook-stats';

export interface IntegrityReport {
  checkedAt: Date;
  /** The last migration applied: both sides of a comparison must be on the same one. */
  migration: string | null;
  /** The latest day anyone marked in this church. */
  latestDay: string | null;
  /** Rows per table for this church (tables that carry tenant_id), by name. */
  tables: { table: string; rows: number }[];
}

/**
 * After a restore (S-078): row counts per table and the latest day, to compare with the same
 * report taken before. The counts are generic (every table with tenant_id, from the catalog);
 * nothing here reads a module's rows. For an admin, counted in his church only, in system mode.
 */
@Injectable()
export class IntegrityService {
  private access?: AdminAccess;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly db: Db,
    private readonly moduleRef: ModuleRef,
  ) {}

  async report(accountId: string, now = new Date()): Promise<IntegrityReport> {
    this.access ??= this.moduleRef.get<AdminAccess>(ADMIN_ACCESS, { strict: false });
    const tenantId = await this.uow.run({ accountId }, () => this.access!.adminChurch(accountId));
    if (!tenantId)
      throw new CoreError('forbidden', "Only a holder of Church Admin's admin permission");
    return this.system.forTenantInRequest(tenantId, 'admin.integrity', async () => {
      const tx = this.db.client;
      const names = await tx.$queryRaw<{ table_name: string }[]>`
        SELECT c.table_name FROM information_schema.columns c
          JOIN information_schema.tables t
            ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
         WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id'
         ORDER BY c.table_name`;
      const tables: IntegrityReport['tables'] = [];
      for (const { table_name } of names) {
        // Names come from the catalog, never from the request.
        const [row] = await tx.$queryRawUnsafe<{ n: bigint }[]>(
          `SELECT count(*) AS n FROM "${table_name.replace(/"/g, '')}" WHERE tenant_id = $1::uuid`,
          tenantId,
        );
        tables.push({ table: table_name, rows: Number(row?.n ?? 0) });
      }
      // day_log is notebook's: its latest day comes through notebook's port.
      const latestDay = await this.moduleRef
        .get<NotebookStats>(NOTEBOOK_STATS, { strict: false })
        .latestDay(tenantId);
      const [migration] = await tx.$queryRaw<{ name: string | null }[]>`
        SELECT max(migration_name) AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL`;
      return {
        checkedAt: now,
        migration: migration?.name ?? null,
        latestDay,
        tables,
      };
    });
  }
}
