# S-059 Events to Church Admin

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration |
| Depends on | S-007 |
| Design | section 12 (coreEvents) |

**As the Core, I tell Church Admin that something happened, reliably, through one door.**

## Backend
- [ ] One sender posts the envelope of section 12 (`id`, `type`, `occurred_at`, `data`) to `CHURCH_ADMIN_EVENTS_URL`.
- [ ] The body is signed with HMAC-SHA256 and a timestamp header, using `CHURCH_ADMIN_EVENTS_SECRET`.
- [ ] Table `webhook_delivery` records every event and attempt; failures are retried from the outbox with backoff; a 2xx ends it.
- [ ] `POST /v1/admin/integration/ping` sends a `ping` and reports the result.
- [ ] With no URL configured, events are recorded as skipped and nothing fails.
- [ ] `docs/church-admin-events.md` describes the envelope, the signature check and each type, for whoever writes the function.
## App
- None.
