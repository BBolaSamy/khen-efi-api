# S-006 OpenAPI contract and breaking-change check

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-002 |
| Design | section 4 (the contract), section 11 |

**As a Flutter developer, I read the API from Swagger on staging and trust that released endpoints do not change under me.**

## Backend
- [ ] Swagger UI at `/docs` when `ENVIRONMENT` is not `production`.
- [ ] `npm run openapi` writes `openapi.json`; CI fails if the committed file differs from the generated one.
- [ ] CI compares the pull request's contract with `staging`'s and fails on a removed path, removed field, changed type or removed error code under `/v1`.
- [ ] The error shape and the shared error codes appear in the contract.
## App
- None.
