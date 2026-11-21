import { Prisma, PrismaClient } from '@prisma/client';

/** A client connected as core_owner, for test setup and cleanup only. */
export function ownerClient(): PrismaClient {
  return new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL });
}

/** A client connected as core_app, the role the service uses. */
export function appClient(url = process.env.DATABASE_URL): PrismaClient {
  return new PrismaClient({ datasourceUrl: url });
}

/**
 * Reference data that migrations insert (client apps, programs). Tests keep it, exactly as
 * every server has it.
 */
export const REFERENCE_TABLES = [
  '_prisma_migrations',
  'client_app',
  'program',
  'program_version',
  'medal_def',
  'feature',
  'feature_default',
];

/**
 * Empties every table of the test database except reference data.
 * Only ever pointed at core_test (see test/int/env.ts).
 */
export async function resetDatabase(owner: PrismaClient): Promise<void> {
  const rows = await owner.$queryRaw<{ name: string }[]>`
    SELECT tablename AS name FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> ALL(${REFERENCE_TABLES})`;
  if (rows.length === 0) return;
  const list = rows.map((r) => `"${r.name}"`).join(', ');
  await owner.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY`);
}

/** Runs fn as core_owner in system mode for one tenant: how tests create fixtures. */
export async function asSystem<T>(
  owner: PrismaClient,
  tenantId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return owner.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.tenant_id', ${tenantId}, true), set_config('app.system', 'on', true)`;
    return fn(tx);
  });
}
