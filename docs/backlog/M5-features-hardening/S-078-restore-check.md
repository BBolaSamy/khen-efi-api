# S-078 Restore check

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | platform |
| Depends on | S-009 |
| Design | section 16 |

**As the owner, I know each month that a backup really restores.**

## Backend
- [ ] `GET /v1/admin/integrity` returns row counts per table and the latest `day_log` date, for comparison after a restore.
- [ ] `docs/restore.md` describes the monthly drill with `core-infra`'s scripts and what to compare.
## App
- None.
