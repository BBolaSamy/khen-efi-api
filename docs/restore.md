# Restore check (S-078)

A backup that was never restored is only a hope. Design section 16 sets two drills, and both
stay on production's own machines: **real data is never moved to the staging server.**

| Drill | When | Where | Who runs it |
| --- | --- | --- | --- |
| Monthly restore | The 2nd of each month, 03:00 Cairo, by itself | A throwaway database inside the backup container, on the production server | khen-efi-infra's `compose/backup/restore-drill.sh`, from cron |
| Worst-case rebuild | Once before launch | A new production server built from Terraform and Ansible | By hand, following khen-efi-infra's README, "Restore a backup" |

This page is what to compare and how. The backup, the restore and the job itself are
khen-efi-infra's.

## What is compared

For one church, every table that carries `tenant_id`, its row count, plus the last migration
applied and the latest day anyone marked. Tables without a church (accounts, sessions,
reference data) are compared with a plain `SELECT count(*)` if needed.

### On a running API: `GET /v1/admin/integrity`

The dashboard's client app `core-admin`, a user with Church Admin's admin permission:

```json
{
  "checked_at": "2026-11-21T09:00:00.000Z",
  "migration": "20261121340000_enrollment_ended_at",
  "latest_day": "2026-11-20",
  "tables": [ { "table": "day_log", "rows": 3650000 }, { "table": "profile", "rows": 10006 } ]
}
```

The row counts are read from the database catalog (every table with `tenant_id`); the latest
day comes from the notebook module through its `NOTEBOOK_STATS` port.

### On a restored copy with no API: the same figures in SQL

The monthly job restores into a temporary PostgreSQL container that runs no API, so it runs
the same counts in SQL on both databases and compares them. The query it uses matches the
endpoint: for each `information_schema.columns` row with `column_name = 'tenant_id'` in a base
table of schema `public`, `SELECT count(*) FROM <table> WHERE tenant_id = $1`; then
`max(migration_name)` from `_prisma_migrations` and `max(day)` from `day_log`.

## The monthly drill (automatic)

Every backup is encrypted to two public keys: the main backup key (its private half is
offline, with two people) and a drill key whose private half is on the server, so the drill
needs nobody. The owner chose this on 22 November 2026 (design section 16).

1. The job downloads the latest dump from R2 and decrypts it with the drill key.
2. It starts a temporary PostgreSQL 18 container with no published port and no volume, and
   restores the dump into it. It records how long the restore took.
3. It compares the figures above between the live database and the copy:

   | Field | Must be |
   | --- | --- |
   | migration | equal (else the backup is older than the code: an incident) |
   | latest day | equal, or the live one is later by the hours since the dump |
   | rows per table | equal, except tables written since the dump (outbox, sessions, marks of today) |

4. It removes the throwaway database and the decrypted file, then sends its heartbeat. A failed
   comparison sends no heartbeat, so the missing heartbeat raises the alert.
5. Record the date, the backup file, the duration and the result in the operations log. A
   failed drill is an incident: the backup is not trusted until a drill passes.

## The worst-case rebuild (once before launch)

1. Take `GET /v1/admin/integrity` on the current production API and keep it (`before.json`).
2. Build a new server from Terraform and Ansible, restore the latest backup there (khen-efi-infra's
   README), start the API on it, and time the whole run.
3. Take the same report on the new server (`after.json`) and compare:

   ```
   diff <(jq -S '.migration, .latest_day, .tables' before.json) \
        <(jq -S '.migration, .latest_day, .tables' after.json)
   ```

4. Destroy whichever server is not kept. Both are production; no copy reaches staging.

## Also check after a rebuild

- The API starts on the restored database (`/health` answers `database: up`): the service
  refuses to run as the owner role, so the restore must keep `core_app` and `core_owner`.
- A makhdoum's day and progress open in the app (read-only check).
- `npm run progress:rebuild` gives the same streaks and trees: progress is derived data and
  must be rebuildable from `day_log`.

## Staging

Staging is restored only from **staging's own** backups, to practise the commands. Its data is
invented (seed and load scripts), never a copy of production.
