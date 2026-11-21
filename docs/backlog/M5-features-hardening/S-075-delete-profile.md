# S-075 Deleting a profile's data

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | identity |
| Depends on | S-058 |
| Design | section 9 |

**As a profile owner, I delete my spiritual data and the app tells me exactly what happened.**

## Backend
- [x] `DELETE /v1/profiles/{id}/data` with `op_id` and a typed confirmation removes days, marks, rule versions, progress, medals, sacrament dates, inbox and links.
- [x] The profile row synced from Church Admin stays, unlinked and empty.
- [x] The response lists what was removed. `access_log` rows are kept.
- [x] A guardian may do this for a child; a follower may not.
## App
- [ ] A confirmation screen whose text matches the response.
