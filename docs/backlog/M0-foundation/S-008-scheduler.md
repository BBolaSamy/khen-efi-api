# S-008 Scheduled jobs in Cairo time

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-004 |
| Design | section 15 (jobs) |

**As the service, I run jobs at fixed Cairo times, once, even if two instances are running.**

## Backend
- [ ] A job helper built on `@nestjs/schedule` with the time zone `Africa/Cairo`.
- [ ] Each run takes a PostgreSQL advisory lock; a second instance skips the run. Covered by a test.
- [ ] After a successful run the job calls `HEARTBEAT_URL_<JOB>` if it is set.
- [ ] A failure is logged with the job name and sent to Sentry.
- [ ] One sample job proves the wiring; real jobs come with their stories.
## App
- None.
