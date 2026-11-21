# S-013 Program of a stage

| | |
| --- | --- |
| Milestone | M1-first-slice |
| Module | programs |
| Depends on | S-012 |
| Design | section 8, section 18 |

**As the app, I load the program of a profile's stage once and cache it.**

## Backend
- [x] Tables `program`, `program_version`, `enrollment`. A program version is immutable after publishing; a change is a new version.
- [x] A program version holds, as data: the items (key, type `check` or `count`, default target, `core` flag), the level ladder, tree thresholds and streak milestones.
- [x] Seed: one stage program with E3traf's default items.
- [x] `GET /v1/programs/{id}` returns the current version with an `ETag`; `If-None-Match` returns 304.
- [x] A profile created in S-012 is enrolled in its stage's current version.
## App
- [ ] `core_domain` caches the program by ETag and exposes item labels by key to the skin.
