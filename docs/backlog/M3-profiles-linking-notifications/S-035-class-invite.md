# S-035 Class invite link and QR

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-033 |
| Design | section 7 |

**As a servant, I share one link for my class so that parents are matched inside it.**

## Backend
- [x] `POST /v1/cohorts/{id}/invite` returns a signed token with an expiry; only a servant assigned to the cohort may create it.
- [x] `POST /v1/profiles/join` accepts the token, limits candidates to that cohort, and raises the tier by one step when the name matches.
- [x] An expired or altered token is refused with `422`.
## App
- [ ] Church Admin shows the link and a QR code. The makhdoum app opens the join form from the link.
