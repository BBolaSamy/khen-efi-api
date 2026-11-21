# S-064 Encouragement from the servant

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | notifications, supervision |
| Depends on | S-056, S-040 |
| Design | section 6 (scenario 3) |

**As a servant, I send a word of encouragement to those who need it.**

## Backend
- [ ] `POST /v1/cohorts/{id}/encourage` with `op_id`, a list of `person_ref` or "all who need it", and a text or a template key.
- [ ] Each target gets an inbox item and a push in the makhdoum app, signed with the servant's name.
- [ ] Text length is limited; sending is rate limited per servant per day.
- [ ] Unlinked people are skipped and reported in the response.
## App
- [ ] Church Admin: "Encourage" on the class summary.
