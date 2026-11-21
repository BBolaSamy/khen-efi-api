import { PrismaClient } from '@prisma/client';
import { seed, SEED } from '../../db/seed';
import { createApp } from '../../src/bootstrap';
import { appClient, asSystem, ownerClient, resetDatabase } from './db';

describe('S-003 roles and the first migration', () => {
  let owner: PrismaClient;
  let app: PrismaClient;

  beforeAll(() => {
    owner = ownerClient();
    app = appClient();
  });
  beforeEach(() => resetDatabase(owner));
  afterAll(async () => {
    await owner.$disconnect();
    await app.$disconnect();
  });

  it('lets core_app use every table core_owner created, with no manual grant', async () => {
    const rows = await app.$queryRaw<{ table: string; ok: boolean }[]>`
      SELECT tablename AS table,
             has_table_privilege(current_user, quote_ident(tablename), 'SELECT,INSERT,UPDATE,DELETE') AS ok
        FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    expect(rows.map((r) => r.table)).toEqual(
      expect.arrayContaining([
        'account',
        'account_identity',
        'account_profile',
        'profile',
        'tenant',
      ]),
    );
    expect(rows.filter((r) => !r.ok)).toEqual([]);
    await expect(app.tenant.create({ data: { name: 'كنيسة' } })).resolves.toHaveProperty('id');
  });

  it('gives core_app ownership of nothing', async () => {
    const [row] = await app.$queryRaw<{ owned: number }[]>`
      SELECT count(*)::int AS owned FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)`;
    expect(row?.owned).toBe(0);
  });

  it('refuses to start the service when connected as the table owner', async () => {
    const original = process.env.DATABASE_URL;
    process.env.DATABASE_URL = process.env.MIGRATION_DATABASE_URL;
    const nest = await createApp();
    try {
      await expect(nest.init()).rejects.toThrow(/Refusing to start: role "core_owner"/);
    } finally {
      process.env.DATABASE_URL = original;
      await nest.close().catch(() => undefined);
    }
  });

  it('keeps person_ref unique within a tenant', async () => {
    const tenant = await owner.tenant.create({ data: { name: 'كنيسة' } });
    const create = () =>
      asSystem(owner, tenant.id, (tx) =>
        tx.profile.create({
          data: { tenantId: tenant.id, displayName: 'بيشوي', personRef: 'p-1' },
        }),
      );
    await create();
    await expect(create()).rejects.toThrow(/Unique constraint/);
  });

  it('seeds one tenant, two accounts and three profiles, and can run twice', async () => {
    await seed();
    await seed();
    const counts = await asSystem(owner, SEED.tenantId, async (tx) => ({
      tenants: await tx.tenant.count(),
      accounts: await tx.account.count(),
      profiles: await tx.profile.count(),
      links: await tx.accountProfile.count(),
    }));
    expect(counts).toEqual({ tenants: 1, accounts: 2, profiles: 3, links: 3 });
  });
});
