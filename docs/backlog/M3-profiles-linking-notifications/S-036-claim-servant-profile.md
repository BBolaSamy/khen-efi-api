# S-036 Open a servant profile in the makhdoum app

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-051 |
| Design | section 7 (a servant who is also a guardian) |

**As a servant who is also a parent, I use my servant notebook from the makhdoum app too.**

## Backend
- [ ] `POST /v1/profiles/{id}/claim-code` (Church Admin session, own profile only) returns a short code valid for 10 minutes, single use.
- [ ] `POST /v1/profiles/claim` (makhdoum app session) with the code links that account to the profile with the role self.
- [ ] Wrong codes are rate limited; a used or expired code returns `422`.
## App
- [ ] Church Admin shows the code; the makhdoum app has "I have a code".
