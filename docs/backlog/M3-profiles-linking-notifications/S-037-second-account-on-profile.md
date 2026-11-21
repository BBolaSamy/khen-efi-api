# S-037 A second account on the same profile

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-033 |
| Design | section 7 (cases table) |

**As a second parent, or a child who got his own phone, I open a profile that already has history.**

## Backend
- [x] A join that matches a profile which already has an active link and data never links at once: it creates a pending request.
- [x] The class servant approves it in Link requests; the existing guardian is notified.
- [x] After approval both accounts open the same profile and see the same data.
- [x] `DELETE /v1/profiles/{id}/links/{account}` lets a guardian remove his own link; the last link cannot be removed this way.
## App
- [ ] "Waiting for approval" state on the profile picker.
