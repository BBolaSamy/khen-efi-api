# S-038 PIN per profile

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-012 |
| Design | section 7 (isolation) |

**As a teenager on a shared phone, I protect my profile from my siblings.**

## Backend
- [x] `PUT /v1/profiles/{id}/pin` sets or removes a PIN, stored hashed.
- [x] Opening a profile with a PIN requires `POST /v1/profiles/{id}/unlock`; the session then carries an unlock that expires.
- [x] Without the unlock every route of that profile returns `403`, also for a guardian on the same account.
- [x] Wrong PINs are rate limited and lock the profile for a growing delay.
## App
- [ ] PIN prompt on the profile picker; set and remove in settings.
