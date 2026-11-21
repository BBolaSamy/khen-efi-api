# S-033 Link requests for the servant

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity, supervision |
| Depends on | S-032, S-052 |
| Design | section 7, section 12 (part C) |

**As a class servant, I review who linked to the children of my class and confirm or reject.**

## Backend
- [x] `GET /v1/cohorts/{id}/link-requests` lists provisional links and pending requests of that cohort: what was typed next to what Church Admin holds, and the tier.
- [x] `POST /v1/link-requests/{id}/approve` and `/reject`, each with `op_id`. `POST /v1/cohorts/{id}/link-requests/approve-all` confirms every high-tier item.
- [x] Rejecting a provisional link removes the link and deletes the marks made during it.
- [x] Only a servant with an assignment on that cohort may call these; others get `403`.
## App
- [ ] Church Admin: Link requests screen with a counter on the class page.
