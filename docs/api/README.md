# Core API for the apps

Everything a Flutter developer needs to call the Core. The contract itself is `openapi.json`
(Swagger UI at `/docs` on local and staging). This page explains the flows and the rules.

## Files here

| File | What it is |
| --- | --- |
| `core-api.postman_collection.json` | Every endpoint, one folder per flow, each with real example responses (success and every refusal) |
| `local.postman_environment.json` | Your machine: API on `localhost:3000`, Firebase Auth Emulator on `127.0.0.1:9099` |
| `staging.postman_environment.json` | Staging: set `base_url` once the domain exists; sign in with the real Firebase app |
| `examples.json` | The raw recorded calls the collection is built from. Do not edit |

The examples are recorded from the end-to-end test suite (`npm run postman:record`), so they
are what the server really returns. Tokens in examples are cut short.

## Try it in Postman (local)

1. Start the backend: see the repository README (database, `npm run emulator:auth`, `npm run start:dev`).
2. Import the collection and the local environment; select **Core local**.
3. Run **0. Local setup → Sign in on the Firebase Auth Emulator**. It stores `id_token`.
4. Run **2. Auth → Exchange**. It stores `access_token` and `refresh_token`.
5. Run **3. Profiles → Create a test profile**, then everything under **4** and **5**.

Or all at once: `npx newman run docs/api/core-api.postman_collection.json -e docs/api/local.postman_environment.json`.

## The flows

### Sign-in and the session

1. Sign in with Firebase in the app (Google or Apple for the makhdoum app; email and password
   in Church Admin). Take the Firebase **ID token**.
2. `POST /v1/auth/exchange` with `id_token` and `client_app` (`makhdoum-app` or `church-admin`).
   You get `access_token` (15 minutes) and `refresh_token`. Keep both in secure storage.
3. Send `Authorization: Bearer <access_token>` on every call.
4. When a call answers **401 `token_expired`**: `POST /v1/auth/refresh` with the refresh token,
   store **both** new tokens, retry the call **once**.
5. A refresh token works once. Sending an old one revokes the whole session: the user signs in
   again. Never refresh in parallel from two places with the same token.
6. Church Admin: **403 `user_not_provisioned`** means the user is not synced to the Core yet:
   show "your account is still being prepared".

### Profiles

- `GET /v1/profiles` is the profile picker: `stage` decides the skin, `features` decides the tabs
  (ignore keys you do not know). Remember the chosen profile; switching reloads everything.
- Every notebook call names the profile in the path: `/v1/profiles/{profile_id}/...`.
  A profile the account may not open answers **403 `forbidden`**.
- Until linking exists, `POST /v1/dev/profiles` (local and staging only) creates a test
  profile linked to you, already enrolled in its stage.

### PIN

- `pin_protected` in the profile list shows a lock. A call on a locked profile answers
  **403 `profile_locked`**: show the PIN screen, then `POST .../unlock` with the PIN. The unlock
  lasts 30 minutes for this session.
- Wrong PIN: **403** with `tries_before_lock`. After 3 wrong PINs: **429 `rate_limited`** with
  `retry_after_seconds` (the wait doubles each time).
- `PUT .../pin` sets it (4 to 6 digits) or removes it (`pin: null`); the profile must be open.

### Program

- `GET /v1/programs/{program_id}` gives the items (key, type, target, core), levels, tree and
  streak milestones. Cache it with the **ETag** and send **If-None-Match**: **304** means your
  copy is current. Labels, icons and art are in the app, looked up by item `key`.

### A day in the notebook

- `GET /v1/profiles/{id}/days/{day}`: draw the screen **only** from this response. The app
  never calculates complete, streak or level.
- `POST /v1/profiles/{id}/days/{day}/marks` with `op_id`, `item`, `value` returns the updated
  day: no second read.
- `day` is `YYYY-MM-DD` in **Africa/Cairo**, sent explicitly with every call, so a mark made at
  23:59 never lands on the next day.
- `progress.streak_milestone` is set only on the mark that reached a milestone: celebrate then.
- `progress.tree`: `stage` 0 means no tree yet (the first complete day plants it); draw
  `thirsty` when yesterday was missed; `dead` after too many missed days (the next complete
  day plants a new one); `fruits` and `branches` are counts to draw.
- `progress.complete_days` counts toward the current `part` of the `level`, out of `days_needed`.
  Levels move at midnight; `level.up` reaches the app as a notification (milestone 3).

### The rule

- `GET /v1/profiles/{id}/rule` lists, for each weekday (0 = Sunday), the items that apply and
  their targets. `source: "personal"` means a servant or the priest set it: show who
  (`set_by`) and since when (`effective_date`). The makhdoum cannot edit it.
- The day response already follows the rule of that day; use the rule screen only to show it.

### Confession and communion

- `POST /v1/profiles/{id}/sacraments` with `op_id`, `kind`, `date`: communion any day in the
  last 90 days, confession today only. Dates only: never send any text.
- They do not change the day, the streak or the tree. The response gives the last date of each.

### Progress and medals

- `GET /v1/profiles/{id}/progress` is the home screen: the same block as the day response.
- `GET /v1/profiles/{id}/medals`: `earned` with dates, `locked` with what earns them. Medals
  arrive a few seconds after the mark that earns them, so refresh the medals screen when it
  opens rather than expecting them in the mark's answer. A medal is never taken back.

### Offline

- Make a new `op_id` (UUID) per mark and store it **with** the mark in the offline queue.
- Send the queue in order when the connection returns, each with its **original** `op_id`. A
  mark the server already has answers 200 with the first result; nothing is applied twice.
- Today and yesterday are editable (yesterday for 24 hours after it ends); the day response
  says so in `editable`. An older day answers **409 `conflict`**: drop that mark from the
  queue and reload the day.

### Devices, push and the inbox

- After sign-in (makhdoum app), `POST /v1/devices` with the FCM token; send it again when FCM
  gives a new one. Keep the returned `id` and `DELETE /v1/devices/{id}` on sign-out.
- A push carries `data.profile_id` (open the app on that profile), `data.kind` and
  `data.inbox_item_id`. Its title is the profile owner's first name.
- Every notification is also in `GET .../inbox` (newest first, cursor paging), even when the
  push never arrived. `POST .../inbox/{item}/read` marks it read.
- `GET` and `PUT .../notification-prefs`: each kind on or off; timed kinds have a Cairo hour
  (`HH:00`). Server reminders: `tree_reminder` (default 20:00), and on Sunday
  `communion_reminder` and `confession_reminder` (default 12:00). Prayer-time reminders stay
  local on the phone.

## Errors

Every error has one shape:

```json
{ "error": { "code": "validation_failed", "message": "A field is invalid",
             "details": { "fields": [{ "field": "item", "problems": ["..."] }] } },
  "request_id": "req_01JD7Z8Q4M9V6T2N0R5K3H1C8B" }
```

Switch on `code`, never on `message`. Quote `request_id` in bug reports.

| Status | Code | What the app does |
| --- | --- | --- |
| 400 | `bad_request` | A bug in the app: log it |
| 401 | `unauthenticated` | Sign in again |
| 401 | `token_expired` | Refresh, retry once |
| 403 | `forbidden` | Hide the action; reload profiles |
| 403 | `user_not_provisioned` | "Your account is still being prepared" |
| 403 | `feature_disabled` | Hide the feature |
| 403 | `profile_locked` | Show the PIN screen, then unlock |
| 404 | `not_found` | Reload |
| 404 | `person_not_synced` | "Not ready yet, try later" |
| 409 | `conflict` | Reload the resource; drop a queued mark |
| 422 | `validation_failed` | `details.fields` names each wrong field |
| 429 | `rate_limited` | Wait `details.retry_after_seconds` |
| 500 | `internal_error` | "Something went wrong"; keep queued marks |

## When the API changes

Nothing inside `/v1` is removed or changes type; new fields and endpoints are added. Read
unknown fields as optional and ignore them. A change that would break the app goes to `/v2`.
