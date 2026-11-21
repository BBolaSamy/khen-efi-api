# S-055 First migration from Church Admin

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration |
| Depends on | S-054 |
| Design | section 12 (part A) |

**As whoever runs the first import, I follow a written order and can check the result.**

## Backend
- [ ] `docs/church-admin-sync.md`: every integration endpoint with a full example body, the order (cohorts, people, users, memberships, assignments), retry rules and error codes.
- [ ] `GET /v1/integration/counts` returns the number of people, users, cohorts and assignments, for comparison with Church Admin.
- [ ] A script in this repository loads a fixture export through the real endpoints and is used in an integration test.
## App
- None.
