// Fake data for local work: one tenant, two accounts, three profiles.
// Invented names only; never real personal data. Safe to run twice.
// Runs as core_owner. RLS is forced on profile tables, so it works in system mode.
import { PrismaClient } from '@prisma/client';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

export const SEED = {
  tenantId: '01937000-0000-7000-8000-000000000001',
  accounts: {
    mother: '01937000-0000-7000-8000-000000000101',
    servant: '01937000-0000-7000-8000-000000000102',
  },
  profiles: {
    child1: '01937000-0000-7000-8000-000000000201',
    child2: '01937000-0000-7000-8000-000000000202',
    servant: '01937000-0000-7000-8000-000000000203',
  },
} as const;

export async function seed(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL is not set');
  const prisma = new PrismaClient({ datasourceUrl: url });
  const t = SEED.tenantId;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.tenant_id', ${t}, true), set_config('app.system', 'on', true)`;

    await tx.tenant.upsert({
      where: { id: t },
      update: {},
      create: { id: t, name: 'كنيسة تجريبية' },
    });

    for (const [key, id] of Object.entries(SEED.accounts)) {
      await tx.account.upsert({ where: { id }, update: {}, create: { id } });
      await tx.accountIdentity.upsert({
        where: { provider_subject: { provider: 'firebase:local', subject: `local-${key}` } },
        update: {},
        create: { accountId: id, provider: 'firebase:local', subject: `local-${key}` },
      });
    }

    const profiles = [
      {
        id: SEED.profiles.child1,
        displayName: 'مينا عادل',
        gender: 'male',
        birthDate: '2015-03-14',
        personRef: 'local-p-1',
      },
      {
        id: SEED.profiles.child2,
        displayName: 'مريم عادل',
        gender: 'female',
        birthDate: '2012-09-02',
        personRef: 'local-p-2',
      },
      {
        id: SEED.profiles.servant,
        displayName: 'كيرلس نبيل',
        gender: 'male',
        birthDate: '1996-01-20',
        personRef: 'local-p-3',
      },
    ];
    for (const p of profiles) {
      await tx.profile.upsert({
        where: { id: p.id },
        update: {},
        create: { ...p, tenantId: t, birthDate: new Date(`${p.birthDate}T00:00:00Z`) },
      });
    }

    // Each profile follows its stage's current program version.
    const stages: Record<string, string> = {
      [SEED.profiles.child1]: 'primary',
      [SEED.profiles.child2]: 'prep',
      [SEED.profiles.servant]: 'servant',
    };
    for (const [profileId, stage] of Object.entries(stages)) {
      const enrolled = await tx.enrollment.count({ where: { profileId } });
      if (enrolled > 0) continue;
      const version = await tx.programVersion.findFirstOrThrow({
        where: { program: { stage } },
        orderBy: { version: 'desc' },
      });
      await tx.enrollment.create({
        data: { tenantId: t, profileId, programVersionId: version.id, levelSince: new Date() },
      });
    }

    const links = [
      { accountId: SEED.accounts.mother, profileId: SEED.profiles.child1, role: 'guardian' },
      { accountId: SEED.accounts.mother, profileId: SEED.profiles.child2, role: 'guardian' },
      { accountId: SEED.accounts.servant, profileId: SEED.profiles.servant, role: 'self' },
    ];
    for (const l of links) {
      await tx.accountProfile.upsert({
        where: { accountId_profileId: { accountId: l.accountId, profileId: l.profileId } },
        update: {},
        create: { ...l, tenantId: t },
      });
    }
  });

  await prisma.$disconnect();
  console.log('db:seed: 1 tenant, 2 accounts, 3 profiles');
}

if (require.main === module) {
  seed().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
