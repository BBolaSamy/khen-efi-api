# S-011 Exchange a Firebase token for a Core session

| | |
| --- | --- |
| Milestone | M1-first-slice |
| Module | identity |
| Depends on | S-010 |
| Design | section 7 (sign-in and session) |

**As a user of either app, I sign in with Firebase once and receive a Core session.**

## Backend
- [x] `POST /v1/auth/exchange` takes `id_token` and `client_app`, verifies the token against that client app's Firebase project only, and returns access and refresh tokens.
- [x] A token from another Firebase project, or an expired or malformed one, returns `401 unauthenticated`.
- [x] Makhdoum app: the first exchange creates `account` and `account_identity (project, uid)`; later exchanges find the same account.
- [x] Church Admin: an unknown `uid` returns `403 user_not_provisioned` and creates nothing.
- [x] Works against the Firebase Auth Emulator locally and in integration tests.
- [x] Rate limited per IP and per identity.
## App
- [ ] After Firebase sign-in the app calls the exchange and keeps the session. `user_not_provisioned` shows "your account is still being prepared".
