# S-043 Notifications for level, medal and link

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | notifications |
| Depends on | S-041, S-022 |
| Design | section 5 (who listens to what) |

**As a makhdoum, I am told when I reach a level, earn a medal, or my profile is confirmed.**

## Backend
- [x] Outbox handlers for `level.up`, `medal.awarded` and `profile.linked` create a notification for the profile.
- [x] Several medals from one day are grouped into one notification.
- [x] A handler failure is retried and never blocks the mark that caused it.
## App
- [ ] The notification opens the level or medal screen.
