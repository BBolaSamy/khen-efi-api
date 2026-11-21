# S-071 Feature guard

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | features, platform |
| Depends on | S-070 |
| Design | section 5 (features), section 10 |

**As the system, a feature that is off for a profile cannot be reached at all.**

## Backend
- [x] A decorator in `platform` lets a controller declare its feature key; the guard in `features` is registered globally. No module imports `features`.
- [x] A route of a feature that is off returns `403 feature_disabled`.
- [x] `GET /v1/profiles` returns the real `features` list, filtered by the caller's app version.
- [x] A feature that is off sends no notifications.
## App
- [ ] Tabs are built from the list; unknown keys are ignored.
