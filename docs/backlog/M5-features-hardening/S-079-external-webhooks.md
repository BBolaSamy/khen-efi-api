# S-079 Events for external projects

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | integration |
| Depends on | S-059 |
| Design | section 12, section 20 (phase 5) |

**As another project, I react to a new level or medal without reading the Core's database.**

## Backend
- [x] A registered `client_app` may hold a webhook URL, a secret and the event types it wants.
- [x] `level.up` and `medal.awarded` are sent with the same envelope, signature and retry as S-059.
- [x] The payload carries `person_ref` and the event, nothing else personal.
## App
- None.
