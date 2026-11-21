# S-063 Changing the level by hand

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | progress, supervision |
| Depends on | S-062, S-020 |
| Design | section 8, section 9 |

**As a class servant or the priest, I place someone on the level that suits him.**

## Backend
- [ ] `PUT /v1/people/{ref}/level` with `op_id`, level and part; requires `set_rule`.
- [ ] `level_since` restarts; complete days counted toward the next part start from zero.
- [ ] Recorded in `access_log`, and the owner is notified.
## App
- [ ] Church Admin: level control next to the rule.
