# S-040 Inbox and notification preferences

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | notifications |
| Depends on | S-039 |
| Design | section 13 |

**As a makhdoum, I find every notification in the app even if the push never arrived, and I choose which kinds I get.**

## Backend
- [x] Table `inbox_item`; every notification is written there before any push is sent.
- [x] `GET /v1/profiles/{id}/inbox` with paging, and `POST /v1/profiles/{id}/inbox/{item}/read`.
- [x] Table `notification_pref`; `GET` and `PUT /v1/profiles/{id}/notification-prefs` turn each kind on or off and set its time.
- [x] A kind that is off writes neither inbox item nor push.
## App
- [ ] Inbox screen and preferences screen.
