// Fails when db/schema.prisma and the SQL migrations disagree.
// Needs SHADOW_DATABASE_URL: an empty database Prisma may reset (never a real one).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env') && !process.env.SHADOW_DATABASE_URL) process.loadEnvFile('.env');
const shadow = process.env.SHADOW_DATABASE_URL;
if (!shadow) {
  console.error('SHADOW_DATABASE_URL is not set');
  process.exit(1);
}
const result = spawnSync(
  'npx',
  [
    '--no-install',
    'prisma',
    'migrate',
    'diff',
    '--from-migrations',
    'db/migrations',
    '--to-schema-datamodel',
    'db/schema.prisma',
    '--shadow-database-url',
    shadow,
    '--exit-code',
  ],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
