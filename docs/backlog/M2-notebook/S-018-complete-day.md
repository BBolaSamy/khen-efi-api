# S-018 Complete day

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | notebook |
| Depends on | S-017 |
| Design | section 8 |

**As everyone who reads progress, "a complete day" means one thing, decided on the server.**

## Backend
- [ ] One pure function decides `complete` from the day's marks and the rule in force: all `core` items of that weekday at their target.
- [ ] Unit tests cover E3traf's cases and the weekday variation.
- [ ] No other code computes completeness; a search for a second implementation finds none.
## App
- [ ] The app shows `complete` from the response and has no completeness logic.
