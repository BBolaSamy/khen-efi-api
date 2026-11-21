# Restore drill (S-078)

A backup that was never restored is only a hope. Once a month, restore the latest backup on
staging and compare it with the source. The backup and restore themselves are core-infra's
(`compose/backup/backup.sh`, and "Restore a backup" in core-infra's README); this page is
what to compare, and how.

## The report

`GET /v1/admin/integrity` (the dashboard's client app `core-admin`, a user with Church
Admin's admin permission) returns, for the admin's church:

```json
{
  "checked_at": "2026-11-21T09:00:00.000Z",
  "migration": "20261121340000_enrollment_ended_at",
  "latest_day": "2026-11-20",
  "tables": [ { "table": "day_log", "rows": 3650000 }, { "table": "profile", "rows": 10006 } ]
}
```

Every table that carries `tenant_id` is counted. Tables without a church (accounts,
sessions, reference data) are not: compare those with `SELECT count(*)` if needed.

## The monthly drill

1. **Before.** On the source (production, read-only), take the report and keep it:

   ```
   curl -s -H "Authorization: Bearer $ADMIN_TOKEN" https://api.<domain>/v1/admin/integrity > before.json
   ```

   Note the backup file the nightly job made just after it (R2, `daily/core-production-<stamp>.dump.age`).
   Rows written between the report and the dump will differ: take the report at a quiet hour.

2. **Restore on staging.** Follow core-infra's README, "Restore a backup", with production's
   backup key, into staging's database. Never copy production data anywhere else, and wipe
   staging's copy when the drill ends (core-infra's rules).

3. **After.** On staging, the same call:

   ```
   curl -s -H "Authorization: Bearer $ADMIN_TOKEN" https://api.staging.<domain>/v1/admin/integrity > after.json
   ```

4. **Compare.**

   | Field | Must be |
   | --- | --- |
   | `migration` | equal (else the restored data is older than the code: stop) |
   | `latest_day` | equal |
   | every `tables[].rows` | equal, except rows written after the report (outbox, sessions) |

   ```
   diff <(jq -S '.migration, .latest_day, .tables' before.json) \
        <(jq -S '.migration, .latest_day, .tables' after.json)
   ```

5. **Time it.** Note how long the restore took; the plan is to know it before launch.

6. **Record** the date, the backup file, the duration and the diff in the operations log.
   A failed comparison is an incident: the backup is not trusted until a drill passes.

## Also check

- The API starts on the restored database (`/health` answers `database: up`): the service
  refuses to run as the owner role, so the restore must keep `core_app` and `core_owner`.
- A makhdoum's day and progress open in the app against staging (read-only check).
- `npm run progress:rebuild` on staging gives the same streaks and trees: progress is
  derived data and must be rebuildable from `day_log`.
