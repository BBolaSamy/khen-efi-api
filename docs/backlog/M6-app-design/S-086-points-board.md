# S-086 Points and the board of each school year

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | notebook, programs, library, supervision |
| Depends on | S-082 |
| Design | `docs/app-design-gap.md` D8 and M3; section 9 |

**As a makhdoum, I see where I stand among my school year; as a servant, I see the boards of
my people's years.**

The owner's answers (30 November 2026): one board per school year of the church, only the
people who use the app, attendance left out for now. This reverses D8 of 27 November.

## Backend
- [x] Each mark writes how many items of the day's rule reached their target
      (`day_log.items_done`); `progress:rebuild` recounts older days.
- [x] Point values are program data (`points`: 1 an item, 2 a complete day, 10 a book).
- [x] `GET /v1/profiles/{id}/leaderboard?period=year|month`: the year's board with names,
      points, places (shared on a tie), the breakdown, the profile's own row; no ids.
- [x] `GET /v1/leaderboard?study_year=&period=` for a servant: the years of the people he
      follows (all for the priest); his people's rows carry `person_ref` and are logged.
- [x] Servants and the priest are on no board; feature `leaderboard`, off for the servant stage.
## Notes
- Every item of the day's rule counts, not only the design's four (owner, 30 November 2026).
- Attendance is not on the board until Church Admin sends it (owner); then it is a new part
  and a new value, nothing else changes.
