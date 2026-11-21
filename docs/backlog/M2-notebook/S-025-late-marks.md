# S-025 Late marks and recalculation

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | notebook, progress |
| Depends on | S-021 |
| Design | section 8 (offline) |

**As a makhdoum who was offline, my marks still count when they arrive late.**

## Backend
- [ ] A mark for a past day is accepted within a grace window after that day ended. The length is a setting, default 24 hours, recorded in `docs/assumptions.md` until the owner confirms it.
- [ ] Accepting a late mark recalculates the affected days and `progress` deterministically; the result equals a full rebuild.
- [ ] Outside the window the mark returns `409 conflict` and the day is `editable: false`.
- [ ] Medals already awarded stay.
## App
- [ ] The offline queue shows a mark the server refused, instead of dropping it silently.
