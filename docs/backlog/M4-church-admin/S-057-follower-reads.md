# S-057 A makhdoum's summary and days, for a follower

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | supervision, notebook |
| Depends on | S-056 |
| Design | section 9, section 11 |

**As a servant, I open one makhdoum and see his progress, and nothing private.**

## Backend
- [ ] `GET /v1/people/{ref}/summary` returns the shape of section 11. Unknown ref: `404 person_not_synced`. Not linked yet: `linked: false` with no progress.
- [ ] `GET /v1/people/{ref}/days/{day}` returns the day shape, read-only.
- [ ] Neither response can contain personal writings; a test asserts the allowed field list.
- [ ] No write route exists for a follower on someone else's days.
- [ ] A person outside the caller's `supervision` returns `403`.
## App
- [ ] Church Admin: "Notebook" button on the person's page.
