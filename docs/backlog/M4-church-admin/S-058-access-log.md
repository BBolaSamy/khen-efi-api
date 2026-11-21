# S-058 Access log and "who follows me"

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | supervision |
| Depends on | S-057 |
| Design | section 9 |

**As a profile owner, I can see who looks at my progress.**

## Backend
- [ ] Every successful read of another person's data writes `access_log` (who, whose, what, when) in the same request.
- [ ] `GET /v1/profiles/{id}/followers` lists who holds a permission on the profile, which permission, and the last time each one looked.
- [ ] `access_log` cannot be changed or deleted through the API.
## App
- [ ] "Who follows me" in settings, in both apps.
