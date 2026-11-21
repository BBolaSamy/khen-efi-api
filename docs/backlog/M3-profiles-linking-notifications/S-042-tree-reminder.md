# S-042 Tree reminder at 20:00

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | notifications, progress |
| Depends on | S-041, S-019, S-008 |
| Design | section 13 |

**As a makhdoum whose tree is on its last day, I am reminded in the evening.**

## Backend
- [ ] A job at 20:00 `Africa/Cairo` finds profiles whose tree would be harmed tomorrow and who have not marked today, through `progress`' service.
- [ ] One notification per profile per day; running the job twice sends nothing new.
- [ ] Respects preferences and features.
## App
- None.
