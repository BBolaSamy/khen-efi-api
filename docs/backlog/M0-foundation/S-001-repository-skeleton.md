# S-001 Repository skeleton

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | none |
| Design | sections 4, 5 |

**As a developer, I clone the repository and have a running service in minutes, so that every later story starts from the same base.**

## Backend
- [ ] NestJS app in TypeScript strict mode, ESLint and Prettier configured, Jest for unit tests and a separate integration test command.
- [ ] Folders `src/modules`, `src/platform`, `db` as in CLAUDE.md.
- [ ] `docker compose up -d postgres` starts PostgreSQL 18 locally with the roles `core_owner` and `core_app` (same script as `core-infra/compose/postgres/init`).
- [ ] `GET /health` returns 200 with the service version and checks the database connection; it returns 503 when the database is down.
- [ ] A two-stage Dockerfile produces a small image that runs as a non-root user and honours `PORT`.
- [ ] Every command listed in CLAUDE.md exists and works, even if it has little to do yet.
- [ ] README: run locally step by step, from clone to a green test run.
## App
- None.
## Out of scope
- Any business table or endpoint.
