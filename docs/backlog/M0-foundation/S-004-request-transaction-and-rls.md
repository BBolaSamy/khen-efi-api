# S-004 Per-request transaction and row-level security

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-003 |
| Design | section 5 (Row-level security), section 7 (Isolation) |

**As a profile owner, my data cannot be read by another profile even if a query forgets its filter.**

## Backend
- [x] A request-scoped unit of work opens one transaction and runs `SET LOCAL app.tenant_id` and `SET LOCAL app.profile_id` before any query of the request.
- [x] RLS is enabled and forced on `profile`-scoped tables, with policies that compare `tenant_id` and `profile_id` to those settings.
- [x] Integration test: with profile A active, a query for profile B's row with no `where` clause returns nothing.
- [x] Integration test: two requests for different profiles reuse one pooled connection, and the second does not see the first's setting.
- [x] Integration test: a query outside the unit of work (no settings) returns no personal rows.
- [x] A documented, explicit way to run system work across profiles (nightly close, sync) that is not reachable from a controller.
## App
- None.
## Notes
- This is the story the whole design rests on. Read by a human before merge.
