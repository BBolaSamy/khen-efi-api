# S-012 List profiles and select the active one

| | |
| --- | --- |
| Milestone | M1-first-slice |
| Module | identity |
| Depends on | S-011 |
| Design | section 7, section 10 (features list) |

**As an account holder, I see the profiles I may open and work as one of them.**

## Backend
- [ ] `GET /v1/profiles` returns the account's profiles: id, display name, stage, role (self or guardian), program id, and `features` (for now a fixed `["notebook"]`).
- [ ] Any `/v1/profiles/{id}/...` route checks `account_profile` and sets the active profile for the request; another account's profile returns `403 forbidden`.
- [ ] Outside production only: `POST /v1/dev/profiles` creates a test profile linked to the caller, so the app can be built before linking exists. The route does not exist when `ENVIRONMENT=production`; a test proves it.
## App
- [ ] Profile picker after sign-in; the chosen profile is remembered; switching reloads everything.
