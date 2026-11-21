# S-003 Prisma, roles and the first migration

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | identity, platform |
| Depends on | S-001 |
| Design | sections 5, 18 |

**As the service, I connect with a role that cannot bypass row-level security, and migrations run with a different role.**

## Backend
- [x] Prisma schema and first migration with `tenant`, `account`, `account_identity`, `profile`, `account_profile`. `profile` has a unique constraint on `(tenant_id, person_ref)`.
- [x] Migrations run with `MIGRATION_DATABASE_URL` (`core_owner`); the service uses `DATABASE_URL` (`core_app`). The service refuses to start if it is connected as a table owner or a superuser.
- [x] Tables created by `core_owner` are usable by `core_app` without a manual grant.
- [x] `npm run db:seed` creates one tenant, two accounts and three profiles with invented names.
- [x] `docs/how-to-add-a-migration.md`: add before remove, RLS policy in the same migration as the table, never edit an applied migration.
## App
- None.
