# S-005 Errors, request id and logging

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-001 |
| Design | section 15 (monitoring); docs/api-conventions.md |

**As a developer, I find any failed request by one id, and every client gets errors in one shape.**

## Backend
- [x] A global filter returns the error shape in `docs/api-conventions.md` for validation errors, known errors and unknown exceptions. No stack trace leaves the service.
- [x] Every request gets a `request_id`, returned in the `X-Request-Id` header and in error bodies.
- [x] Logs are one JSON object per line with `request_id`, `account_id` and `profile_id` when known. Tokens, phones and names are never logged.
- [x] A typed way to throw a known error by code, with the codes of the conventions file defined once.
- [x] Errors go to Sentry when `SENTRY_DSN` is set; nothing breaks when it is not.
## App
- [ ] The API client in `core_domain` maps the error shape to one error type with `code` and `request_id`.
