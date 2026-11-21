# S-051 Users sync and servant provisioning

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration, identity |
| Depends on | S-050, S-011 |
| Design | section 7 (sign-in), section 12 |

**As a servant, my Church Admin sign-in works in the Core without creating anything myself.**

## Backend
- [x] `PUT /v1/integration/users/{uid}` with the Firebase `uid`, the linked `person_ref`, email and approval state.
- [x] An approved user gets an account, an `account_identity` for Church Admin's project, and his person's profile enrolled in the "servant" program, linked with the role self.
- [x] A disabled user loses his sessions and his refresh is refused.
- [x] A user whose person has not arrived yet is kept pending and completed when the person arrives.
- [x] After this, `POST /v1/auth/exchange` with that user's token succeeds; before it, it returns `user_not_provisioned`.
## App
- [ ] Church Admin calls the exchange after its own sign-in and approval check.
