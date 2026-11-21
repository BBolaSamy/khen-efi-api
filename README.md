# core-api

The backend of Spiritual Core: one NestJS service and one PostgreSQL 18 database.
Start with `CLAUDE.md` (rules and commands) and `docs/system-design.md` (the design).

## Run locally, from clone to a green test run

1. **Node 20.19 or newer.** `node --version`.
2. **Install.** `npm ci` (also generates the Prisma client).
3. **Settings.** `cp .env.example .env`. The defaults match the local database below.
4. **Database.** Pick one:
   - Docker: `docker compose up -d postgres`
   - No Docker: `npm run db:local` in a second terminal (an embedded PostgreSQL 18, data in
     `.local/pgdata`; `npm run db:local -- --reset` starts from empty).

   Both run the same init scripts (`docker/postgres/init`): the roles `core_owner` and
   `core_app`, the database `core` and the test database `core_test`.
5. **Migrate and seed.** `npm run db:migrate && npm run db:seed`
6. **Run.** `npm run start:dev`, then `curl localhost:3000/health`.
   Swagger UI is at `http://localhost:3000/docs`.
7. **Check everything.**

   ```
   npm run lint && npm run typecheck
   npm test
   npm run test:int
   npm run check:boundaries
   npm run openapi:check && npm run openapi:breaking
   npm run db:check-schema
   ```

The same checks run on every pull request (`.github/workflows/checks.yml`).

## Image

```
docker build --build-arg APP_VERSION=$(git rev-parse --short HEAD) -t core-api .
docker run --rm --env-file .env -e PORT=3000 -p 3000:3000 core-api            # the service
docker run --rm --env-file .env core-api node scripts/migrate.mjs              # migrations
```

The image runs as the non-root `node` user and listens on `PORT`.

## Two database roles

| Variable | Role | Used by |
| --- | --- | --- |
| `DATABASE_URL` | `core_app`: owns nothing, subject to row-level security | the service |
| `MIGRATION_DATABASE_URL` | `core_owner`: owns the schema | `npm run db:migrate` only |
