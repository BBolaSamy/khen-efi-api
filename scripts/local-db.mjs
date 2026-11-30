// Local PostgreSQL 18 without Docker, for machines where Docker is not available.
// Runs the same init scripts as the container (docker/postgres/init/*.sh): it reads the
// SQL out of each script's heredoc, so there is one source for roles and grants.
//
//   npm run db:local            # start (data kept in .local/pgdata), Ctrl-C to stop
//   npm run db:local -- --reset # wipe the data directory first
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dataDir = join(root, '.local', 'pgdata');
const initDir = join(root, 'docker', 'postgres', 'init');
const env = {
  POSTGRES_USER: 'postgres',
  POSTGRES_PASSWORD: 'postgres_local',
  POSTGRES_DB: 'core',
  OWNER_DB_PASSWORD: 'core_owner_local',
  APP_DB_PASSWORD: 'core_app_local',
};
const port = Number(process.env.LOCAL_DB_PORT ?? 5432);

if (process.argv.includes('--reset')) rmSync(dataDir, { recursive: true, force: true });
const fresh = !existsSync(join(dataDir, 'PG_VERSION'));

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: env.POSTGRES_USER,
  password: env.POSTGRES_PASSWORD,
  port,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'timezone=UTC'],
});

if (fresh) await pg.initialise();
await pg.start();

if (fresh) {
  await pg.createDatabase(env.POSTGRES_DB);
  for (const file of readdirSync(initDir)
    .filter((f) => f.endsWith('.sh'))
    .sort()) {
    for (const block of heredocs(readFileSync(join(initDir, file), 'utf8'))) {
      const client = pg.getPgClient(block.database, 'localhost');
      await client.connect();
      // psql runs each statement alone; one multi-statement query is one transaction, which
      // CREATE DATABASE refuses. Those blocks go statement by statement.
      const statements = /CREATE DATABASE/i.test(block.sql)
        ? block.sql.split(/;\s*$/m).filter((sql) => sql.trim() !== '')
        : [block.sql];
      for (const sql of statements) await client.query(sql);
      await client.end();
    }
    console.log(`applied ${file}`);
  }
}

console.log(
  `PostgreSQL ${fresh ? 'initialised and ' : ''}running on localhost:${port}. Ctrl-C to stop.`,
);
const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

/** Each `psql ... --dbname X <<'EOSQL' ... EOSQL` block, with psql :'var' values filled in. */
function heredocs(script) {
  const vars = {};
  for (const m of script.matchAll(/-v (\w+)="\$(\w+)"/g)) vars[m[1]] = env[m[2]];
  const blocks = [];
  const re = /--dbname "?\$?\{?(\w+)\}?"?[^\n]*<<'EOSQL'\n([\s\S]*?)\nEOSQL/g;
  for (const m of script.matchAll(re)) {
    const database = m[1] === 'POSTGRES_DB' ? env.POSTGRES_DB : m[1];
    const sql = m[2].replace(
      /:'(\w+)'/g,
      (_, name) => `'${String(vars[name]).replace(/'/g, "''")}'`,
    );
    blocks.push({ database, sql });
  }
  return blocks;
}
