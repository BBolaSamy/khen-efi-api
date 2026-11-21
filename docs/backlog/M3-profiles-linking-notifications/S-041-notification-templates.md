# S-041 Notification templates per stage

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | notifications, programs |
| Depends on | S-040, S-013 |
| Design | section 13 |

**As a makhdoum, the words I receive fit my age and never blame me.**

## Backend
- [ ] Templates are data in the program version, keyed by notification kind, in Arabic.
- [ ] The rendered text starts with the profile owner's first name.
- [ ] A missing template falls back to a default and logs a warning.
- [ ] A test fails if a template contains a word from a short deny list (blame and loss wording kept in the repository).
## App
- None.
