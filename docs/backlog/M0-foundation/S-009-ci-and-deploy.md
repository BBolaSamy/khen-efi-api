# S-009 Pipeline: checks, image, deploy to staging

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-001, core-infra I-05 |
| Design | section 15 (pipeline and branches) |

**As a developer, I merge into `staging` and see my change on the staging server without doing anything else.**

## Backend
- [ ] Pull request workflow: lint, typecheck, unit tests, integration tests with a PostgreSQL service, boundary check, OpenAPI check, and a trial of all migrations on an empty database.
- [ ] Push to `staging`: build the image once, tag it with the commit SHA, push to GitHub Container Registry, deploy over SSH with the script from `core-infra`.
- [ ] Deploy runs migrations as a one-off container before switching `api`, then checks `/health`; a failed health check leaves the previous version running and fails the workflow.
- [ ] Push to `main`: after manual approval of the `production` environment, deploy the image that was built for the same code on `staging`. No rebuild.
- [ ] `docs/rollback.md`: redeploy a previous image tag.
- [ ] `staging` is the default branch; `staging` and `main` are protected.
## App
- None.
## Notes
- Needs from the owner: GitHub Environments `staging` and `production` with their secrets, and the deploy key installed on the server.
