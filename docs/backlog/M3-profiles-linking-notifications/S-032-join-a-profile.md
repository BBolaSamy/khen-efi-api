# S-032 Link a child by matching

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-031, S-050 |
| Design | section 7 (linking) |

**As a guardian, I enter my child's data once and he starts his notebook, without a code.**

## Backend
- [x] `POST /v1/profiles/join` with `op_id`, name, birth date and one phone. Only unlinked profiles of the tenant are candidates.
- [x] High: the account is linked provisionally with the role guardian and the profile is returned. Medium: a `link_request` is created and the response says "pending". Weak: the response says "not found".
- [x] The response never contains a name or any data the caller did not type.
- [x] A provisional link is only possible on a profile with no spiritual data; otherwise it becomes a pending request.
- [x] Rate limited per account and per IP, with a small fixed number of attempts per day.
- [x] Emits `profile.linked` when a link becomes active.
## App
- [ ] The join form, and the three outcomes: start now, waiting for your servant, talk to your servant.
