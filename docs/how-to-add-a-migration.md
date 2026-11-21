# How to add a migration

Migrations are SQL files in `db/migrations/<timestamp>_<name>/migration.sql`, applied by
`npm run db:migrate` as `core_owner`. `db/schema.prisma` describes the same tables for the
Prisma client; `npm run db:check-schema` fails when the two disagree.

## Steps

1. Change `db/schema.prisma`.
2. Generate the DDL for the change and start a new migration folder from it:

   ```
   mkdir db/migrations/$(date -u +%Y%m%d%H%M%S)_<name>
   npx prisma migrate diff --from-migrations db/migrations --to-schema-datamodel db/schema.prisma \
     --shadow-database-url "$SHADOW_DATABASE_URL" --script > db/migrations/<folder>/migration.sql
   ```

3. Add by hand what Prisma cannot express: `CHECK` constraints, functions, and for every new
   table with personal data, row-level security (below).
4. `npm run db:migrate && npm run db:check-schema && npx prisma generate`, then the tests.

## Rules

- **Add before remove.** Never drop or rename a column or table in the same release that stops
  using it. Add the new one, ship, move the code, and remove the old one in a later release.
  The previous image must keep working on the new schema, because rollback redeploys it
  without touching the database.
- **RLS in the same migration as the table.** A table with personal data gets `tenant_id`,
  `profile_id`, and in the same file:

  ```sql
  ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
  ALTER TABLE <t> FORCE ROW LEVEL SECURITY;
  CREATE POLICY <t>_isolation ON <t>
    USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
    WITH CHECK (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()));
  ```

- **Never edit an applied migration.** Once merged into `staging` it may have run on a
  server; fix forward with a new migration.
- **No grants by hand.** `core_owner`'s default privileges give `core_app` read and write on
  every new table and sequence. `core_app` never owns anything.
- **No destructive migration without the owner's approval** (see `CLAUDE.md`).
