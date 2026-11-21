import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { ConfigModule } from '../../src/platform/config/config.module';
import { RequestContext } from '../../src/platform/context/request-context';
import { DatabaseModule } from '../../src/platform/database/database.module';
import { Db } from '../../src/platform/database/db';
import { PrismaService } from '../../src/platform/database/prisma.service';
import { SystemWork } from '../../src/platform/database/system-work';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { asSystem, ownerClient, resetDatabase } from './db';

/** Invented people in two churches. */
interface World {
  tenantA: string;
  tenantB: string;
  profileA: string;
  profileB: string;
  profileOtherTenant: string;
}

async function buildWorld(owner: PrismaClient): Promise<World> {
  const tenantA = (await owner.tenant.create({ data: { name: 'كنيسة أ' } })).id;
  const tenantB = (await owner.tenant.create({ data: { name: 'كنيسة ب' } })).id;
  const [profileA, profileB] = await asSystem(owner, tenantA, async (tx) => [
    (await tx.profile.create({ data: { tenantId: tenantA, displayName: 'يوسف' } })).id,
    (await tx.profile.create({ data: { tenantId: tenantA, displayName: 'مارينا' } })).id,
  ]);
  const profileOtherTenant = await asSystem(
    owner,
    tenantB,
    async (tx) =>
      (await tx.profile.create({ data: { tenantId: tenantB, displayName: 'أبانوب' } })).id,
  );
  return { tenantA, tenantB, profileA, profileB, profileOtherTenant };
}

describe('S-004 per-request transaction and row-level security', () => {
  const originalUrl = process.env.DATABASE_URL!;
  let owner: PrismaClient;
  let uow: UnitOfWork;
  let db: Db;
  let system: SystemWork;
  let prisma: PrismaService;
  let world: World;
  let close: () => Promise<void>;

  beforeAll(async () => {
    owner = ownerClient();
    // One pooled connection, so every unit of work below reuses the same backend.
    process.env.DATABASE_URL = `${originalUrl}?connection_limit=1`;
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, DatabaseModule],
    }).compile();
    await moduleRef.init();
    uow = moduleRef.get(UnitOfWork);
    db = moduleRef.get(Db);
    system = moduleRef.get(SystemWork);
    prisma = moduleRef.get(PrismaService);
    close = () => moduleRef.close();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    world = await buildWorld(owner);
  });

  afterAll(async () => {
    process.env.DATABASE_URL = originalUrl;
    await close();
    await owner.$disconnect();
  });

  const asProfile = <T>(profileId: string, fn: () => Promise<T>) =>
    uow.run({ tenantId: world.tenantA, profileId }, fn);

  it('sets app.tenant_id and app.profile_id before any query of the unit', async () => {
    const settings = await asProfile(
      world.profileA,
      () =>
        db.client.$queryRaw<{ tenant: string; profile: string }[]>`
        SELECT current_setting('app.tenant_id') AS tenant, current_setting('app.profile_id') AS profile`,
    );
    expect(settings).toEqual([{ tenant: world.tenantA, profile: world.profileA }]);
  });

  it('with profile A active, a query with no where clause returns only A', async () => {
    const rows = await asProfile(world.profileA, () => db.client.profile.findMany());
    expect(rows.map((r) => r.id)).toEqual([world.profileA]);

    const b = await asProfile(world.profileA, () =>
      db.client.profile.findUnique({ where: { id: world.profileB } }),
    );
    expect(b).toBeNull();
  });

  it('refuses to write a row for another profile', async () => {
    await expect(
      asProfile(world.profileA, () =>
        db.client.profile.create({ data: { tenantId: world.tenantA, displayName: 'دخيل' } }),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('two units for different profiles on one pooled connection do not share settings', async () => {
    const first = await asProfile(world.profileA, async () => ({
      pid: (await db.client.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]?.pid,
      ids: (await db.client.profile.findMany()).map((r) => r.id),
    }));
    const second = await asProfile(world.profileB, async () => ({
      pid: (await db.client.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]?.pid,
      ids: (await db.client.profile.findMany()).map((r) => r.id),
      setting: (
        await db.client.$queryRaw<{ p: string }[]>`SELECT current_setting('app.profile_id') AS p`
      )[0]?.p,
    }));

    expect(second.pid).toBe(first.pid);
    expect(first.ids).toEqual([world.profileA]);
    expect(second.ids).toEqual([world.profileB]);
    expect(second.setting).toBe(world.profileB);
  });

  it('after a unit ends, the same connection carries no setting and sees no personal row', async () => {
    await asProfile(world.profileA, () => db.client.profile.findMany());
    const [after] = await prisma.$queryRaw<{ p: string | null }[]>`
      SELECT current_setting('app.profile_id', true) AS p`;
    expect(after?.p ?? '').toBe('');
    await expect(prisma.profile.findMany()).resolves.toEqual([]);
    await expect(prisma.accountProfile.findMany()).resolves.toEqual([]);
  });

  it('a query outside any unit of work returns no personal rows, and Db refuses it', async () => {
    await expect(prisma.profile.findMany()).resolves.toEqual([]);
    expect(() => db.client).toThrow(/No unit of work/);
  });

  it('system work sees every profile of its tenant and none of another tenant', async () => {
    const ids = await system.forTenant(world.tenantA, () => db.client.profile.findMany());
    expect(ids.map((r) => r.id).sort()).toEqual([world.profileA, world.profileB].sort());
    await expect(system.tenantIds()).resolves.toHaveLength(2);
  });

  it('system work cannot start inside an HTTP request', () => {
    expect(() =>
      RequestContext.run({ origin: 'http' }, () =>
        system.forTenant(world.tenantA, () => Promise.resolve(1)),
      ),
    ).toThrow(/cannot run inside an HTTP request/);
  });

  it('a failed unit rolls back everything it wrote', async () => {
    await expect(
      system.forTenant(world.tenantA, async () => {
        await db.client.profile.create({ data: { tenantId: world.tenantA, displayName: 'مؤقت' } });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const count = await system.forTenant(world.tenantA, () => db.client.profile.count());
    expect(count).toBe(2);
  });
});
