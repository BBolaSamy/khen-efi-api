/**
 * The load-test seed (S-077): LOAD_PROFILES profiles (default 10,000) in a church of their
 * own, each with LOAD_DAYS days of history (default 365), progress, and a ready session.
 * Writes load/tokens.csv: one refresh token and profile id per line, for k6 and
 * scripts/load-local.ts (git-ignored). Invented data only. Never on production.
 *
 *   npx ts-node --transpile-only scripts/load-seed.ts
 */
import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'node:fs';
import {
  hashRefreshToken,
  newRefreshToken,
  refreshTokenExpiry,
} from '../src/modules/identity/domain/refresh-token';

const LOAD_TENANT = '01937000-0000-7000-8000-00000000a0ad';

async function main() {
  if (process.env.ENVIRONMENT === 'production') throw new Error('never on production');
  const profiles = Number(process.env.LOAD_PROFILES ?? 10_000);
  const days = Number(process.env.LOAD_DAYS ?? 365);
  const db = new PrismaClient({ datasourceUrl: process.env.MIGRATION_DATABASE_URL });
  const started = Date.now();
  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.system', 'on', true), set_config('app.tenant_id', ${LOAD_TENANT}, true)`;
      await tx.$executeRaw`INSERT INTO tenant (id, name) VALUES (${LOAD_TENANT}::uuid, 'كنيسة اختبار الحمل') ON CONFLICT DO NOTHING`;
      await tx.$executeRaw`
        INSERT INTO profile (tenant_id, person_ref, display_name, study_year, birth_date, gender)
        SELECT ${LOAD_TENANT}::uuid, 'load-' || n, 'مخدوم ' || n || ' اختبار حمل', 4, date '2015-01-01' + (n % 365), CASE WHEN n % 2 = 0 THEN 'male' ELSE 'female' END
          FROM generate_series(1, ${profiles}::int) n
        ON CONFLICT (tenant_id, person_ref) DO NOTHING`;
      await tx.$executeRaw`
        INSERT INTO enrollment (tenant_id, profile_id, program_version_id, level_since)
        SELECT p.tenant_id, p.id, v.id, current_date - ${days}::int
          FROM profile p
          JOIN program pr ON pr.stage = 'primary'
          JOIN LATERAL (SELECT id FROM program_version WHERE program_id = pr.id ORDER BY version DESC LIMIT 1) v ON true
         WHERE p.tenant_id = ${LOAD_TENANT}::uuid
           AND NOT EXISTS (SELECT 1 FROM enrollment e WHERE e.profile_id = p.id)`;
      await tx.$executeRaw`
        INSERT INTO day_log (tenant_id, profile_id, day, program_version_id, marks, complete)
        SELECT e.tenant_id, e.profile_id, current_date - d, e.program_version_id,
               jsonb_build_object('prayer_prime', 1, 'prayer_compline', (d % 3 > 0)::int, 'bible', 2),
               d % 3 > 0
          FROM enrollment e
          CROSS JOIN generate_series(1, ${days}::int) d
         WHERE e.tenant_id = ${LOAD_TENANT}::uuid
        ON CONFLICT DO NOTHING`;
      await tx.$executeRaw`
        INSERT INTO progress (tenant_id, profile_id, current_streak, longest_streak, complete_days, closed_through, tree_stage)
        SELECT tenant_id, id, 2, 30, ${Math.floor((days * 2) / 3)}::int, current_date - 1, 3
          FROM profile WHERE tenant_id = ${LOAD_TENANT}::uuid
        ON CONFLICT (profile_id) DO NOTHING`;
    },
    { timeout: 30 * 60_000 },
  );

  // One account and one session per profile, with a refresh token the load test starts from.
  // FORCE row-level security applies to the owner too: reads run in system mode.
  const system = <T>(
    fn: (tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]) => Promise<T>,
  ) =>
    db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.system', 'on', true), set_config('app.tenant_id', ${LOAD_TENANT}, true)`;
        return fn(tx);
      },
      { timeout: 10 * 60_000 },
    );
  const ids = await system(
    (tx) =>
      tx.$queryRaw<{ id: string }[]>`SELECT p.id FROM profile p
       WHERE p.tenant_id = ${LOAD_TENANT}::uuid
         AND NOT EXISTS (SELECT 1 FROM account_profile ap WHERE ap.profile_id = p.id)
       ORDER BY p.person_ref`,
  );
  const lines = ['refresh_token,profile_id'];
  const expiresAt = refreshTokenExpiry(new Date());
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000);
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.system', 'on', true), set_config('app.tenant_id', ${LOAD_TENANT}, true)`;
        for (const { id } of batch) {
          const token = newRefreshToken();
          const account = await tx.account.create({ data: {} });
          await tx.accountProfile.create({
            data: { accountId: account.id, profileId: id, tenantId: LOAD_TENANT, role: 'guardian' },
          });
          const session = await tx.session.create({
            data: { accountId: account.id, clientAppKey: 'makhdoum-app' },
          });
          await tx.refreshToken.create({
            data: { sessionId: session.id, tokenHash: hashRefreshToken(token), expiresAt },
          });
          lines.push(`${token},${id}`);
        }
      },
      { timeout: 5 * 60_000 },
    );
  }
  // A second run adds no profile: keep the sessions file it wrote the first time.
  if (ids.length > 0) writeFileSync('load/tokens.csv', `${lines.join('\n')}\n`);
  const rows = await system(
    (tx) =>
      tx.$queryRaw<
        { n: bigint }[]
      >`SELECT count(*) AS n FROM day_log WHERE tenant_id = ${LOAD_TENANT}::uuid`,
  );
  console.log(
    `seeded ${ids.length} profiles, ${rows[0]?.n} days, in ${Math.round((Date.now() - started) / 1000)} s`,
  );
  await db.$disconnect();
}

void main();
