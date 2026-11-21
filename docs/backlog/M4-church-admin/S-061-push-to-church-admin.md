# S-061 Push to servants through Church Admin

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | notifications, integration |
| Depends on | S-059, S-056 |
| Design | section 12, section 13 |

**As a servant, I am told in Church Admin when my class needs me.**

## Backend
- [x] A `push.send` event carries recipients (Firebase `uids` or a permission name), title, body, `code` and `params`.
- [x] The Sunday 12:00 job sends each servant one digest: how many in his cohorts need encouragement. No names in the push text.
- [x] A new pending link request sends `code: coreLinkRequest` to the cohort's servants, at most once an hour per cohort.
- [x] A servant's own notebook notifications (level, medal, rule changed) go through the same event, not through the makhdoum Firebase project.
- [x] The payload documentation states that the function must add `senderUID` and must not set a new `type`.
## App
- [ ] Church Admin opens the right screen by `code`; an unknown code opens the notifications list.
