# S-023 Read progress

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | progress |
| Depends on | S-019, S-020 |
| Design | section 11 |

**As a makhdoum, I see streak, tree and level in one call.**

## Backend
- [x] `GET /v1/profiles/{id}/progress` returns streak, longest streak, level, part, complete days, days needed and the tree state.
- [x] The values equal the `progress` block of the day response.
## App
- [ ] Home screen summary.
