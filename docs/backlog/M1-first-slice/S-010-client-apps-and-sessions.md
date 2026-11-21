# S-010 Client apps and Core sessions

| | |
| --- | --- |
| Milestone | M1-first-slice |
| Module | identity, platform |
| Depends on | S-004, S-005 |
| Design | section 7 (sign-in and session), section 11 |

**As a signed-in user, I hold a Core session that does not depend on Firebase after the first exchange.**

## Backend
- [ ] Table `client_app` (key, name, Firebase project id, scopes) seeded with `makhdoum-app` and `church-admin`.
- [ ] Sessions: a signed access token valid 15 minutes carrying account, client app and scopes; a refresh token stored hashed, rotated on every use.
- [ ] `POST /v1/auth/refresh` returns a new pair; a reused old refresh token revokes the whole session.
- [ ] A global guard validates the access token; an expired one returns `401 token_expired`. Public routes are marked explicitly.
- [ ] A scope decorator restricts a route to client apps that hold the scope.
## App
- [ ] `core_domain` stores both tokens in secure storage, adds the header, refreshes on `token_expired` and retries the request once.
