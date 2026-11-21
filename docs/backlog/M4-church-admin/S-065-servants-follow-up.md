# S-065 Servants follow-up

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | supervision |
| Depends on | S-056, S-052 |
| Design | section 9 |

**As the priest or a service leader, I see how the servants are doing.**

## Backend
- [ ] `GET /v1/cohorts` includes, for a holder of `follow_servants` or the priest role, a cohort of the servants of each service.
- [ ] The same summary and person endpoints work for servants; the privacy rules are identical.
- [ ] A service leader without `follow_servants` gets `403`.
- [ ] The servant sees the priest and the leader in "who follows me".
## App
- [ ] Church Admin: Servants follow-up screen.
