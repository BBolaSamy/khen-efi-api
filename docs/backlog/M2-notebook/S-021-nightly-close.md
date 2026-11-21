# S-021 Nightly close

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | progress |
| Depends on | S-019, S-020, S-008 |
| Design | section 8, section 15 (jobs) |

**As the system, I close each day at midnight Cairo time so that trees, levels and summaries are right in the morning.**

## Backend
- [ ] A job at 00:00 `Africa/Cairo` closes the previous day for every enrolled profile, in batches.
- [ ] Closing `(profile, day)` happens once; running the job twice changes nothing.
- [ ] If the service restarts midway, the next run finishes the remaining profiles.
- [ ] It applies end-of-day tree rules, promotes levels, and emits `day.closed`.
- [ ] A heartbeat is sent after success; a failure is reported.
- [ ] Test with a clock set just before and just after midnight, and on the two daylight-saving change days of Egypt.
## App
- None.
