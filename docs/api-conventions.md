# API conventions

Every endpoint follows these. A story may add to them; it may not contradict them.

## Shape

- Base path `/v1`. JSON only. Field names in `snake_case`.
- A day is `YYYY-MM-DD` in `Africa/Cairo`. A timestamp is ISO 8601 in UTC.
- Ids are opaque strings to clients. Church Admin's person id is always called `person_ref`.
- Lists use cursor paging: `?limit=50&cursor=...`, response `{ "items": [...], "next_cursor": null }`.
- Read endpoints that return stable definitions (programs) send `ETag` and honour `If-None-Match`.

## Authentication

- `Authorization: Bearer <Core access token>` on everything except `/v1/auth/*` and `/health`.
- Access tokens live 15 minutes. Refresh with `POST /v1/auth/refresh`.
- Integration endpoints (`/v1/integration/*`) use a server key, never a user session.
- The active profile is in the path (`/v1/profiles/{id}/...`). The server checks on every
  request that the account may open that profile.

## Writes

- Every write carries `op_id` (a UUID made by the client). Repeating a request with the same
  `op_id` returns the first result and changes nothing.
- A write returns the updated resource, so the app never needs a second read.

## Errors

One shape, always:

```json
{ "error": { "code": "feature_disabled", "message": "Human readable, English", "details": {} },
  "request_id": "req_01JD..." }
```

| Status | Code | When |
| --- | --- | --- |
| 400 | `bad_request` | Malformed request |
| 401 | `unauthenticated` | No valid token |
| 401 | `token_expired` | Access token expired; refresh |
| 403 | `forbidden` | No permission on this profile, person or cohort |
| 403 | `user_not_provisioned` | Church Admin user not synced yet |
| 403 | `feature_disabled` | The feature is off for this profile |
| 404 | `not_found` | Unknown resource |
| 404 | `person_not_synced` | `person_ref` has not reached the Core yet |
| 409 | `conflict` | State does not allow the action |
| 422 | `validation_failed` | A field is wrong; `details` names it |
| 429 | `rate_limited` | Too many attempts |

Codes are part of the contract. Add new ones; never rename one.

## Documentation

- DTOs carry `@nestjs/swagger` decorators with an example. `openapi.json` is generated, never
  written by hand, and updated in the same pull request.
- Swagger UI is served at `/docs` outside production.
