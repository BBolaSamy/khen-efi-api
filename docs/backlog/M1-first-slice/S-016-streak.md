# S-016 Streak

| | |
| --- | --- |
| Milestone | M1-first-slice |
| Module | progress |
| Depends on | S-015 |
| Design | section 8 (fixed and configured) |

**As a makhdoum, I see my streak grow when I mark days in a row.**

## Backend
- [ ] Table `progress` with current streak, longest streak and number of complete days.
- [ ] The streak rule is a pure function ported from E3traf, with unit tests on its cases (first day, consecutive days, a missed day, marking yesterday within the allowed window).
- [ ] `notebook` calls `progress` inside the mark transaction; the day response carries the new streak.
- [ ] `progress` can be rebuilt from `day_log` by a command, and the rebuilt result equals the stored one in a test.
- [ ] Streak milestones come from the program version, not from code.
## App
- [ ] The home screen shows the streak from the day response and celebrates a milestone when the response says one was reached.
## Notes
- Port from `docs/reference/e3traf` when it is there. If it is missing, follow "When something is missing" in CLAUDE.md.
