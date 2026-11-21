# S-073 Church settings

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | features |
| Depends on | S-072 |
| Design | section 10, section 7 (isolation) |

**As the system admin, I set church-wide values without a release.**

## Backend
- [ ] A settings table per tenant with typed, validated keys; `GET` and `PUT /v1/admin/settings/{key}`.
- [ ] First key: the minimum study year for an independent account, default sixth primary.
- [ ] `POST /v1/profiles/join` uses it: below the minimum, a link is only possible with the role guardian.
## App
- None.
