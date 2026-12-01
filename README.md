# khen-efi-api

The backend of Khen Efi («خين اتفي»), called the Core: one NestJS service and one PostgreSQL 18 database.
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
5. **Firebase Auth Emulator** (Java 21 needed): `npm run emulator:auth` in another terminal.
   `.env` points the service at it; sign-in tokens are then checked against the emulator.
6. **Migrate and seed.** `npm run db:migrate && npm run db:seed`
7. **Run.** `npm run start:dev`, then `curl localhost:3000/health`.
   Swagger UI is at `http://localhost:3000/docs`.
8. **Check everything.**

   ```
   npm run lint && npm run typecheck
   npm test
   npm run test:int
   npm run check:boundaries
   npm run test:e2e                      # the whole app journey over real HTTP
   npm run openapi:check && npm run openapi:breaking
   npm run db:check-schema
   ```

`npm run check:all` runs all of them in order and stops at the first failure. `npm run ci` is the
CI, run before every merge into `staging`. Before a push, run `npm run pre-pr`: the same checks
on the committed files. The pre-push hook (on after `npm install`) refuses a commit whose files
did not pass it; `git push --no-verify` is the emergency exit, to be explained in the pull
request. GitHub Actions (`.github/workflows/ci.yml`) runs only when started by hand, to save
the quota (design section 15).
It starts the local database and the Auth Emulator if they are not running, then runs
`check:all`.

## The whole pipeline

`npm run pipeline` runs everything, infrastructure and backend, and ends with the hand-off for
the app developers:

1. khen-efi-infra's checks (`../khen-efi-infra/scripts/check.sh`, or `../core-infra` in a checkout under the old name; tools not installed run in containers)
2. every backend check, then the end-to-end journey recorded into the Postman collection
3. the Docker image, built for linux/amd64 as the servers run it
4. two packages, one per team, each with only its own guide and collection:
   `out/makhdoum-app-<date>-<commit>.zip` (`docs/api/makhdoum-app.md`) and
   `out/church-admin-<date>-<commit>.zip` (`docs/api/church-admin.md`, the app and its
   backend), each with the environments, `openapi.json` and a `HANDOFF.md`

Needs Node, Java 21 and Docker running. If it says the collection or the contract changed,
commit `docs/api` and `openapi.json`.

## Release

`npm run release -- staging` and `npm run release -- production`, from your own machine.
See `docs/release.md` (checks, build on the staging server, deploy, rollback).

## For the app developers

`docs/api/` has the Postman collection (every flow, with real example responses), its
environments and a guide to sign-in, profiles, the notebook, offline marks and errors.
Refresh it after an API change with `npm run postman:record`.

## Image

```
docker build --build-arg APP_VERSION=$(git rev-parse --short HEAD) -t khen-efi-api .
docker run --rm --env-file .env -e PORT=3000 -p 3000:3000 khen-efi-api            # the service
docker run --rm --env-file .env khen-efi-api node scripts/migrate.mjs              # migrations
```

The image runs as the non-root `node` user and listens on `PORT`.

## Two database roles

| Variable | Role | Used by |
| --- | --- | --- |
| `DATABASE_URL` | `core_app`: owns nothing, subject to row-level security | the service |
| `MIGRATION_DATABASE_URL` | `core_owner`: owns the schema | `npm run db:migrate` only |

## Client apps

`client_app` holds each registered client: its scopes and the Firebase project its sign-in
tokens come from. The migration registers `makhdoum-app` and `church-admin` with the Firebase
emulator's `demo-` project ids. On each server, set the real ids once, as `core_owner`:

```sql
UPDATE client_app SET firebase_project_id = '<makhdoum project id>' WHERE key = 'makhdoum-app';
UPDATE client_app SET firebase_project_id = '<church admin project id>' WHERE key = 'church-admin';
-- The dashboard signs in with Church Admin's users, so the same project:
UPDATE client_app SET firebase_project_id = '<church admin project id>' WHERE key = 'core-admin';
```

Staging (1 December 2026): `makhdoum-staging` for `makhdoum-app`, `church-data-admin` for
`church-admin` and `core-admin`.

Access tokens are signed with `AUTH_TOKEN_SECRET` (at least 32 characters, different on every
server). Changing it signs everyone out within 15 minutes; refresh tokens keep working.
