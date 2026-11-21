# S-062 Setting the rule

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | notebook, supervision |
| Depends on | S-017, S-057 |
| Design | section 9 (who sets the rule) |

**As a class servant or the priest, I give one person a rule that fits him.**

## Backend
- [x] `GET /v1/people/{ref}/rule` returns the rule in force, who set it, and the items the person's stage offers.
- [x] `PUT /v1/people/{ref}/rule` with `op_id`, `effective_date` (today or later) and items with targets per weekday creates a new `rule_version` with `set_by`.
- [x] Only items of the stage are accepted. A past `effective_date` returns `422`.
- [x] Requires the `set_rule` permission on that person; others get `403`. The owner cannot change his own rule.
- [x] Past days keep their version. The latest version is the one in force.
- [x] The change is written to `access_log` and the owner is notified.
## App
- [ ] Church Admin: "Rule" button on the makhdoum notebook and on Servants follow-up. Both apps show who set the rule.
