# S-022 Medals

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | progress |
| Depends on | S-021 |
| Design | section 8 |

**As a makhdoum, I earn medals for what I do, and a medal is never taken back.**

## Backend
- [x] Tables `medal_def` (seeded from `badges.ts`) and `medal_award`.
- [x] Conditions are evaluated in outbox handlers for `day.marked` and `day.closed`, never in the request.
- [x] A medal is awarded once per profile; awards are never deleted.
- [x] `GET /v1/profiles/{id}/medals` returns earned medals with dates, and locked ones with their condition.
- [x] A new award emits `medal.awarded`.
## App
- [ ] Medals screen; names and artwork come from the skin by medal key.
