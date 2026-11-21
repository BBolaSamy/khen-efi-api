# S-017 Rule versions

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | notebook |
| Depends on | S-015 |
| Design | section 8, section 9 (who sets the rule) |

**As a makhdoum, each of my days is judged by the rule that applied on that day.**

## Backend
- [ ] Table `rule_version`: profile, `effective_date`, items and targets per weekday, `set_by` (program default, or an account), `created_at`.
- [ ] A day uses the latest version whose `effective_date` is on or before it. With no personal version, the program's default applies.
- [ ] `day_log` stores which rule version it was judged by; a past day keeps its version when a new one is added.
- [ ] `GET /v1/profiles/{id}/rule` returns the rule in force, who set it and since when.
- [ ] A rule may only contain items that exist in the profile's program version.
## App
- [ ] "My rule" screen: items by weekday, and who set it.
## Out of scope
- Changing the rule (S-062).
