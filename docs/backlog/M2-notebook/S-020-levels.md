# S-020 Levels

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | progress, programs |
| Depends on | S-018 |
| Design | section 8 |

**As a makhdoum, I move up a level after enough complete days.**

## Backend
- [x] `enrollment` holds level, part and `level_since`.
- [x] Promotion is a pure function: with E3traf's values, 8 levels, each of 3 parts of 120 complete days. The numbers come from the program version.
- [x] Reaching a new part or level emits `level.up`.
- [x] The day response and `progress` carry level, part, complete days in this part and days needed.
## App
- [ ] Levels screen from `progress`.
