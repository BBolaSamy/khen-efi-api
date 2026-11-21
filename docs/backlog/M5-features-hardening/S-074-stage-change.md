# S-074 Moving between stages

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | programs, integration |
| Depends on | S-052, S-020 |
| Design | section 8 (moving between stages) |

**As a makhdoum, I move to the next stage and take everything with me.**

## Backend
- [x] When a membership moves a profile to a service of another stage, a new `enrollment` opens in that stage's program and the old one closes.
- [x] History, medals, streak, tree and level are unchanged; a test compares them before and after.
- [x] From that day the day response uses the new stage's items; past days keep theirs.
- [x] A personal rule with items the new stage lacks ends on the change date.
- [x] Emits `enrollment.changed`; `GET /v1/profiles` shows the new stage.
## App
- [ ] The makhdoum app switches skin on the next launch.
