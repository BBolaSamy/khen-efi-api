# S-019 The tree

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | progress |
| Depends on | S-016, S-018 |
| Design | section 8 |

**As a makhdoum, my tree grows with complete days, gets thirsty when I stop, and bears fruit when I persist.**

## Backend
- [ ] Tree state on `progress`: stage, thirsty, fruits, branches, planted date.
- [ ] Growth, thirst, fruit, branch, death and replanting are pure functions ported from `tree.ts`, driven by thresholds in the program version.
- [ ] Unit tests reproduce E3traf's cases, including the fruit after 7 complete days in a row and reaching the last stage at day 100.
- [ ] The tree updates in the mark transaction; what only happens when a day ends is left to S-021.
## App
- [ ] The tree screen draws the stage and state from `progress`; artwork belongs to the skin.
