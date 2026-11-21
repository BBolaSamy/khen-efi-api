# S-056 Cohorts and class summary

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | supervision |
| Depends on | S-052, S-021 |
| Design | section 12 (following makhdoumeen) |

**As a servant, I open my class and see who marked today and who needs encouragement.**

## Backend
- [x] `GET /v1/cohorts` returns the cohorts the caller may follow.
- [x] Table `daily_summary`, kept up to date by handlers for `day.marked` and `day.closed`.
- [x] `GET /v1/cohorts/{id}/summary` returns per member: `person_ref`, linked or not, marked today, complete days in the last 7, streak, level, `needs_encouragement`.
- [x] `needs_encouragement` is a pure function ported from `followup.ts`, calculated on each person's own rule.
- [x] A cohort outside the caller's assignments returns `403`. A cohort of 100 members answers with a fixed number of queries.
## App
- [ ] Church Admin: Class follow-up screen.
