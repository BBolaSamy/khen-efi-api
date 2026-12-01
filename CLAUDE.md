# khen-efi-api

The backend of Khen Efi («خين اتفي»), called the Core: one NestJS service and one PostgreSQL database that own the
spiritual notebook (rule, daily marks, streak, tree, levels, medals) and who may follow whom.
Two Flutter apps call it: the makhdoum app and Church Admin.

## Read before you work

- `docs/system-design.md`: the agreed design. It wins over anything you assume. Read the
  section for the area you touch (section numbers are stable).
- `docs/backlog/README.md`: how work is cut into stories and which one is next.
- `docs/api-conventions.md`: error shape, idempotency, naming. Follow it for every endpoint.
- `docs/reference/e3traf/`: the original rule engine. Port it; do not invent rules.
- `docs/design-conformance.md`: where each part of the design lives, who owns each table,
  the ports and events. Keep it current when a module, table, port or event changes.

If the design and a story disagree, stop and ask. Do not pick one silently.

## Stack

TypeScript (strict), NestJS, Prisma, PostgreSQL 18, Jest, `@nestjs/swagger`, `@nestjs/schedule`,
`firebase-admin`. Docker for local PostgreSQL and for the released image.

## Layout

```
src/modules/<name>/
  <name>.module.ts
  index.ts          # the only file other modules may import
  api/              # controllers and DTOs. No logic, no repository calls
  application/      # <Name>Service: the one exported service (other services stay inside)
  domain/           # pure functions and types. No NestJS, no Prisma, no I/O
  infra/            # repositories for THIS module's tables only
  events.ts         # events this module emits, with payload types
src/platform/       # transaction + RLS, auth guard, outbox, scheduler, logging, ports, time
                    # (a port: a contract platform holds, one module provides, another uses)
db/                 # Prisma schema and migrations (RLS policies are SQL in migrations)
```

Modules: `identity`, `programs`, `notebook`, `progress`, `supervision`, `notifications`,
`features`, `library`, `integration`, `insights` (the dashboard's reads, owner 1 Dec 2026). Allowed dependencies are the "Depends on" column in section 5 of
the design. `platform` depends on no module.

## Rules that are not negotiable

1. **Module boundaries.** Import another module only through its `index.ts`. Never read or
   write another module's tables; inject its service. No dependency cycles. The boundary
   lint must pass.
2. **Rules live in `domain/`.** A rule of the notebook (complete day, streak, tree, level,
   medal) is a pure function with unit tests. Controllers and repositories hold no rules.
3. **Row-level security.** Every table with personal data has `tenant_id` and `profile_id`
   and an RLS policy. Every request runs in one transaction that sets `app.tenant_id` and
   `app.profile_id` with `SET LOCAL`. The service connects as `core_app`; only migrations
   use `core_owner`. Never use the owner role at runtime and never disable RLS to make a
   test pass.
4. **Direct call or event.** Call another module directly only when the result is needed in
   the same transaction (`notebook` calls `progress`). Everything else is an outbox event,
   written in the same transaction as the data it describes.
5. **Idempotent writes.** Every write endpoint takes an `op_id`. Sending it twice has one
   effect.
6. **The server decides.** Apps display; they never calculate rules. A response carries
   everything the screen needs.
7. **The contract.** Nothing inside `/v1` is removed or changes type. Additive changes only.
   Update the OpenAPI output in the same pull request as the code.
8. **Time.** A "day" is a calendar date in `Africa/Cairo`. Store timestamps in UTC.
9. **Privacy.** Followers get progress only. No endpoint returns personal writings to anyone
   but the owner. Every read of another person's data writes `access_log`.

## Workflow

The owner wants the whole backlog built without being asked at each step. `/build` runs it;
`docs/backlog/STATUS.md` is the memory between sessions.

- One story, one branch, one pull request into `staging`. Branch name: `s-014-mark-item`.
- Do not wait for approval of a plan. Write the acceptance lines as tests first, then the code.
- A story is done when every Backend line has a passing test and `npm run ci` is green (lint,
  typecheck, unit, integration, e2e, boundary and OpenAPI checks). Then merge it and take the
  next one. `npm run ci` is the gate: run it before a merge. Before a push, `npm run pre-pr`
  (the same checks on the committed files); the pre-push hook refuses a commit it did not pass.
  GitHub Actions runs only by hand, to save the quota (design section 15).
- Releasing (`npm run release`) is the owner's step; never run it unless asked in the session.
- Never merge red, and never get to green by weakening a test.
- Commit messages: imperative, story id first (`S-014 accept marks with op_id`).
- Update this file when a command or a convention changes.
- A new or changed endpoint goes into `test/e2e/catalog.ts` and the journey, then
  `npm run postman:record` refreshes the Postman collection in the same pull request.

### When something is missing

- **A decision the design does not make:** take the most conservative reading, write it in
  `docs/assumptions.md` (what, why, which story), and continue.
- **Something only the owner can provide** (a secret, an account, a file, a running server):
  build and test everything that does not need it, mark the rest in `STATUS.md`, continue
  with the next ready story.
- **E3traf's source is not in `docs/reference/e3traf/`:** build the engine from the numbers
  in section 8 of the design, keep every threshold as data in the program version, and list
  each rule you had to assume in `docs/assumptions.md`. Do not present assumed rules as E3traf's.
- **A conflict between a story and the design, or a change that breaks a rule below:** do
  not resolve it yourself. Mark the story blocked with the question and move on.

## Commands

These are created by story S-001. Keep the list current.

```
docker compose up -d postgres     # local database (Docker)
npm run db:local                  # local database without Docker (embedded PostgreSQL 18)
npm run emulator:auth             # Firebase Auth Emulator (Java 21), needed by test:int
npm run start:dev                 # service with watch
npm run lint && npm run typecheck
npm test                          # unit tests
npm run test:int                  # integration tests against real PostgreSQL
npm run test:e2e                  # the whole app journey over real HTTP (service + emulator + DB)
npm run postman:record            # rerun e2e, record examples, rebuild docs/api Postman files
npm run db:migrate                # apply migrations as core_owner
npm run db:seed                   # fake data for local work
npm run progress:rebuild          # recount each day's items reached (points) and recalculate progress
npm run openapi                   # write openapi.json
npm run openapi:check             # fail if openapi.json is out of date
npm run routes                    # write docs/routes.md (every route, its access and feature)
npm run routes:check              # fail if docs/routes.md is out of date
npm run openapi:breaking          # fail on a breaking change under /v1 against staging
npm run db:check-schema           # fail if schema.prisma and the migrations disagree
npm run check:boundaries          # module import rules
npm run check:all                 # every check above, stops at the first failure
npm run ci                        # the CI: starts the DB and emulator if needed, then check:all
npm run pre-pr                    # ci on the committed files, then the pre-push hook lets them through
npm run pipeline                  # infra checks + ci + Postman record + image + out/ hand-off zip
npm run firebase:check -- <key>   # the real Firebase project: key, FCM, push sender, sign-in
npm run staging:smoke -- <url> <key> [integration key]  # a live server end to end, cleans up
INTEGRATION_KEY=<key> npm run staging:full -- <url> <key> [church-admin key]  # every endpoint live
npm run release -- staging        # owner only: checks, build on staging, deploy (docs/release.md)
node dist/main.js system-admin invite [--owner] <email>   # on a server: a dashboard invite link (S-106)
npm run release -- production     # owner only: same image to production, typed approval
```

## Never do without asking

- Run anything against production, or use production secrets.
- Remove or rename a field, endpoint or error code inside `/v1`.
- Write a destructive migration (drop or rename a column or table). Add first, remove in a
  later release.
- Add a new service (queue, cache, search) or a module that is not in the design.
- Weaken a test, skip a check, or mark a failing test as expected to get to green.
- Copy real personal data into fixtures, logs or tests. Use invented Arabic names.
- Push to `main`. `main` receives merges from `staging` only.
