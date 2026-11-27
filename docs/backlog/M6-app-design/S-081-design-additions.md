# S-081 What the app's screens need

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | notebook, progress, supervision, identity |
| Depends on | S-080 |
| Design | `docs/app-design-gap.md`, part 3 (P1 to P6) |

**As the app, every screen of the design reads what it shows from the API.**

## Backend
- [x] P1 `GET /v1/profiles/{id}/days?from=&to=`: complete, marked or neither for each day (at
      most 93); the same for a servant at `GET /v1/people/{ref}/days`, logged.
- [x] P2 and P3 `GET /v1/profiles/{id}/about`: gender, school year and the next one with the
      next Nayrouz, church, classes and their servants by name.
- [x] P4 every locked medal carries `progress` (`value` of `goal`).
- [x] P5 `GET /v1/people/{ref}/medals` for the servant, logged.
- [x] P6 the class summary carries `tree_thirst_state` and `last_communion` (one query for the
      whole class).
## Notes
- P7 (part names) and P8 (what each item asks for) are program data the owner provides; P9 (a
  new medal in the mark's answer) is not possible since medals are judged after the commit:
  the app refreshes the medals screen.
