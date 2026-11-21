// Applies every pending migration as core_owner. Used locally, in CI and by the deploy
// (as a one-off container before `api` is switched). Never edits an applied migration.
//
//   npm run db:migrate                 # uses MIGRATION_DATABASE_URL
//   MIGRATION_DATABASE_URL=... node scripts/migrate.mjs
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env') && !process.env.MIGRATION_DATABASE_URL) process.loadEnvFile('.env');

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  console.error('MIGRATION_DATABASE_URL is not set');
  process.exit(1);
}

const result = spawnSync(
  'npx',
  ['--no-install', 'prisma', 'migrate', 'deploy', '--schema', 'db/schema.prisma'],
  { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } },
);
process.exit(result.status ?? 1);
