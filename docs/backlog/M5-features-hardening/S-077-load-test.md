# S-077 Load test

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | platform |
| Depends on | S-009 |
| Design | section 17 |

**As the owner, I know what the server carries before launch.**

## Backend
- [ ] A k6 script in `load/`: sign in, load the day, mark items, read progress, for a 2,000-user peak.
- [ ] A seed for 10,000 profiles with a year of history.
- [ ] Results (p50, p95, errors, CPU, RAM) written to `docs/load-test.md`. Any query above 50 ms at p95 is examined and indexed.
## App
- None.
## Notes
- Running it needs the staging server. Writing the script and the seed does not.
