# S-039 Devices and push to the makhdoum app

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | notifications, identity |
| Depends on | S-012 |
| Design | section 13 |

**As a makhdoum, I receive notifications addressed to my profile on the phones that can open it.**

## Backend
- [ ] `POST /v1/devices` registers a push token and platform for the account (makhdoum app only); `DELETE /v1/devices/{id}` on sign-out.
- [ ] A notification is addressed to a profile; devices are found through the accounts linked to it.
- [ ] Sending uses `firebase-admin` with the makhdoum project's key, in batches, with high priority for user-visible messages. Tokens FCM reports as invalid are removed.
- [ ] The payload carries the profile id so the app opens on that profile.
- [ ] With no key configured (local, tests) sending is a logged no-op.
## App
- [ ] Register the token after sign-in; tapping a notification opens its profile.
