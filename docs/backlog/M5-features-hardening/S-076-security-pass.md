# S-076 Rate limits and a security pass

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | platform |
| Depends on | S-065 |
| Design | section 17 (security) |

**As the owner, I know every route is limited and guarded as designed.**

## Backend
- [x] Rate limits on sign-in, refresh, join, claim, PIN, encourage and integration routes, with limits in configuration.
- [x] A generated table in `docs/routes.md`: every route, its scope, its feature key and whether it reads another person's data. CI fails if a route is missing from it.
- [x] A test enumerates all tables and fails if one with `profile_id` has no RLS policy.
- [x] A test calls every `/v1/profiles/{id}` and `/v1/people/{ref}` route as an unrelated account and expects `403`.
- [x] Dependencies audited; no secret or personal field in logs, checked by a test on the logger.
## App
- None.
