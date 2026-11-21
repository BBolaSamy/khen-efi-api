# S-070 Feature catalog and settings

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | features |
| Depends on | S-052 |
| Design | section 10 |

**As the system admin, I decide per service which features exist.**

## Backend
- [x] Tables `feature` (key, name, lowest app version) and `feature_setting` (scope: church, stage or service; key; on or off).
- [x] A pure function resolves the effective list for a profile: service beats stage, stage beats church.
- [x] Seed: `notebook` on for the church; the "servant" stage limited to `notebook`.
- [x] Unit tests for each level of override.
## App
- None.
