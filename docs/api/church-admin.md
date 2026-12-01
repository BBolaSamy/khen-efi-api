# Core API for Church Admin

For the developer of Church Admin: the Flutter app that servants and the priest use, and its
backend (Hasura event triggers and Firebase Cloud Functions). You do not need to know how the
Core works inside. This page tells you what to call, when, and what comes back.

It has two parts. Keep them apart in your code too:

- **[Part A: the Church Admin app](#part-a-the-church-admin-app).** A servant or the priest,
  signed in with Firebase in Church Admin, talks to the Core with a user session.
- **[Part B: Church Admin's backend](#part-b-church-admins-backend).** Server to server, in both
  directions: your Cloud Functions send people, classes and assignments to the Core with a
  server key, and the Core posts messages to one function you host, `coreEvents`.

The makhdoum app (the children's and young people's app) has its own guide. The dashboard
(`core-admin`) gets one short note at the end.

## Contents

- [0. Before you start](#0-before-you-start)
- [Part A: the Church Admin app](#part-a-the-church-admin-app)
  - [A1. Sign-in and the session](#a1-sign-in-and-the-session)
  - [A2. Who may see and do what](#a2-who-may-see-and-do-what)
  - [A3. At start: the servant's profile and his cohorts](#a3-at-start-the-servants-profile-and-his-cohorts)
  - [A4. The servant's own notebook](#a4-the-servants-own-notebook)
  - [A5. Class follow-up: the class list](#a5-class-follow-up-the-class-list)
  - [A6. A person's notebook: summary, days, medals](#a6-a-persons-notebook-summary-days-medals)
  - [A7. The rule and the level](#a7-the-rule-and-the-level)
  - [A8. Encouragement](#a8-encouragement)
  - [A9. Link requests and class invite links](#a9-link-requests-and-class-invite-links)
  - [A10. Edit requests](#a10-edit-requests)
  - [A11. The library](#a11-the-library)
  - [A12. The servants' points board](#a12-the-servants-points-board)
  - [A13. Servants follow-up (service leader and priest)](#a13-servants-follow-up-service-leader-and-priest)
  - [A14. Privacy: what is logged](#a14-privacy-what-is-logged)
  - [A15. Features that are off](#a15-features-that-are-off)
  - [A16. Endpoints per screen](#a16-endpoints-per-screen)
  - [A17. Errors and what the app shows](#a17-errors-and-what-the-app-shows)
- [Part B: Church Admin's backend](#part-b-church-admins-backend)
  - [B1. The rules of the sync](#b1-the-rules-of-the-sync)
  - [B2. Cohorts](#b2-cohorts)
  - [B3. People](#b3-people)
  - [B4. Users](#b4-users)
  - [B5. Memberships, servant assignments and the priest](#b5-memberships-servant-assignments-and-the-priest)
  - [B6. Confession and communion dates](#b6-confession-and-communion-dates)
  - [B7. Answers and retries](#b7-answers-and-retries)
  - [B8. The first migration](#b8-the-first-migration)
  - [B9. The nightly reconciliation](#b9-the-nightly-reconciliation)
  - [B10. Counts](#b10-counts)
  - [B11. The other direction: the coreEvents function](#b11-the-other-direction-the-coreevents-function)
  - [B12. Checklist for the backend developer](#b12-checklist-for-the-backend-developer)
- [The dashboard (core-admin)](#the-dashboard-core-admin)

## 0. Before you start

### What you get from the Core team

| Item | Where it goes |
| --- | --- |
| The Core's base URL, per environment (local: `http://localhost:3000`, staging: `https://139-99-105-53.sslip.io`, Swagger UI at `/docs` on staging) | The app and the backend |
| The integration key | **The backend only.** Never in the app, never in the repository |
| The `coreEvents` shared secret (32 characters or more) | The backend only. You give the Core team your function's URL |
| Confirmation that the Core knows Church Admin's Firebase project | Nothing to do on your side (see below) |

The Core accepts ID tokens from Church Admin's own Firebase project, **`church-data-admin`**:
the Core team registers that project id for the client `church-admin` on each server.
Locally, the Firebase Auth Emulator stands in for it (project `demo-church-admin`).

### Files

| File | What it is |
| --- | --- |
| `docs/api/church-admin.postman_collection.json` | Every call of this guide, with real answers recorded from the test suite (success and refusals). Folder 10 uses the integration key |
| `docs/api/local.postman_environment.json`, `staging.postman_environment.json` | Postman environments. `servant_access_token` holds a Church Admin session; `integration_key` the server key |
| `openapi.json` | The contract. Swagger UI is at `/docs` on local and staging |

The Dart models and calls can be generated from `openapi.json` (each operation has a stable
`operationId`, such as `Cohorts_summary` or `People_setRule`). Write by hand only the session
renewal and a new `op_id` for each write.

### Conventions

- JSON only, field names in `snake_case`.
- A **day** is `YYYY-MM-DD` in **Africa/Cairo**. A timestamp is ISO 8601 in UTC.
- **Every write from the app carries `op_id`**: a UUID the app makes. Sending the same request
  again with the same `op_id` has one effect. Make a new `op_id` for each new action.
- A write answers with the updated resource: no second read.
- Read unknown fields as optional and ignore them. Nothing inside `/v1` is removed or changes
  type; new fields and routes are added.

### Ids

| Id | What it is |
| --- | --- |
| `person_ref` | **Your** person id (the `id` of the person in Church Admin's database). Everything about a person is keyed on it. The Core never gives you an id to store |
| `core:<uuid>` as a `person_ref` | A person who joined from a class link in the makhdoum app and has **no record in Church Admin** (see [A5](#a5-class-follow-up-the-class-list)) |
| Cohort `id` | The Core's id of a service, class or group (a UUID). The cohort routes take it |
| Cohort `ref` | **Your** id of the cohort, returned next to `id` so you can map one to the other |
| `uid` | The Firebase uid of a Church Admin user (what is in the ID token) |

### Errors

Every error has one shape. Switch on `code`, never on `message`. Quote `request_id` in a bug
report.

```json
{ "error": { "code": "validation_failed", "message": "A field is invalid",
             "details": { "fields": [{ "field": "effective_date", "problems": ["effective_date is before 2026-12-01"] }] } },
  "request_id": "req_01JD7Z8Q4M9V6T2N0R5K3H1C8B" }
```

The codes and what the app does with each are in [A17](#a17-errors-and-what-the-app-shows).

---

# Part A: the Church Admin app

Servants and the priest. Every call in this part sends `Authorization: Bearer <access_token>`.
The Core gives Church Admin **progress only** (marks, streak, tree, level, medals, last
confession and communion dates), never personal writings. Names, classes and photos are
already in Church Admin: the screens join the Core's answers to them on `person_ref`.

Church Admin must never stop because of the Core. If the Core is down, or the user is not
synced yet, the new screens show «حسابك لسه بيتجهز» and the rest of the app works as usual.

## A1. Sign-in and the session

1. The user signs in to Church Admin with email and password, as today, and passes your
   "account approved" check.
2. Take the Firebase ID token (`getIdToken()`) and exchange it:

   `POST /v1/auth/exchange`

   ```json
   { "id_token": "<Firebase ID token>", "client_app": "church-admin" }
   ```

   ```json
   { "access_token": "eyJhbGciOiJI…", "refresh_token": "xasO_JIxgTHt…", "token_type": "Bearer",
     "expires_in": 900, "account_id": "01a22d0e-7a85-797f-b40e-b7f8ec5864dc" }
   ```

3. Keep both tokens in secure storage. The access token lives 15 minutes.
4. An interceptor adds `Authorization: Bearer <access_token>` to every call. On
   **401 `token_expired`**: `POST /v1/auth/refresh` with `{ "refresh_token": "…" }`, store
   **both** new tokens, retry the call once. If the refresh fails, repeat the exchange with a
   fresh Firebase ID token, without the servant noticing.
5. A refresh token works **once**. Sending an old one revokes the whole session. Never refresh
   from two places in parallel with the same token.
6. **Sign out:** `POST /v1/auth/sign-out` with `{ "op_id": "<uuid>" }` (204). The session ends
   on the server. Then sign out of Firebase and delete the stored tokens. Church Admin has no
   `device_id`: its pushes are yours (see [B11](#b11-the-other-direction-the-coreevents-function)).

What can go wrong at the exchange:

| Answer | Meaning | The app shows |
| --- | --- | --- |
| **403 `user_not_provisioned`** | The user has never been synced to the Core as approved ([B4](#b4-users)). Normal for a new servant until your backend's sync runs | «حسابك لسه بيتجهز» |
| 401 `unauthenticated` "This account is disabled" | Was synced, then disabled or unapproved in Church Admin | Treat as signed out of the new screens |
| 401 `unauthenticated` "The Firebase token is not valid for this app" | Token from another Firebase project, expired, or `client_app` wrong | Sign in again |
| 422 `validation_failed` (field `client_app`) | `client_app` is not `church-admin` | A bug: log it |
| 429 `rate_limited` | Too many exchanges (30 a minute per IP, 10 per user) | Wait `details.retry_after_seconds` |

When a user is disabled in Church Admin and the sync reaches the Core, every session of the
account ends: the next refresh fails. An access token already issued lives out its 15 minutes.

Church Admin users are created only by the sync, never on first sign-in. `DELETE /v1/account`
answers 403 for a Church Admin session: the account is managed in Church Admin.

## A2. Who may see and do what

Permissions come **only** from the assignments your backend syncs ([B5](#b5-memberships-servant-assignments-and-the-priest)),
never from the token. A change in Church Admin applies at the next sync; removing an
assignment removes the permission at once.

| Role | Comes from | Follows | May set rule and level |
| --- | --- | --- | --- |
| Class servant | An assignment of kind `servant` on a class or a service, with `view` | The members of that cohort and of every class under it, **within the assignment's scope**: `gender` (boys or girls) and `study_year`, checked against the person's own fields | Only with `set_rule` |
| Service leader | An assignment with `follow_servants` on a service | The **servants** assigned to cohorts under that service (view only). To also follow the makhdoumeen, the same assignment needs `view` | Never: the leader views only |
| Priest | An assignment of kind `priest` (no cohort) | Every makhdoum and every servant of the church | Always, for everyone |

Rules the Core applies on every call:

- A person outside the caller's assignments, or outside its scope, is **403 `forbidden`**. A
  boys' servant gets 403 on a girl of his class.
- A cohort the caller does not reach is **403 `forbidden`**; an unknown cohort id is
  **404 `not_found`**.
- Only the priest adds and removes library books.
- A servant never opens his own notebook through `/v1/people/...` (403): he uses his own
  profile ([A4](#a4-the-servants-own-notebook)).
- `follow_servants` alone does not open link requests, edit requests or the class list of
  makhdoumeen: those need `view`.

## A3. At start: the servant's profile and his cohorts

Call both once after sign-in, and again when a call answers 403 (assignments may have changed).

`GET /v1/profiles`: the servant's own profile, on the `servant` stage.

```json
{ "items": [ { "id": "01a22d0e-8115-7f23-9dfa-74b3bcd19f0b", "display_name": "بيشوي سمير حنا",
               "stage": "servant", "role": "self",
               "program_id": "01937000-0000-7000-8000-000000001005",
               "features": ["library", "notebook"], "pin_protected": false } ],
  "next_cursor": null }
```

Keep `id` (his `profile_id`) for [A4](#a4-the-servants-own-notebook). `features` lists what is
on for him: hide what is not there.

`GET /v1/cohorts`: the cohorts he may follow. Show the «كراسة» (Notebook) button on a person
only when the person belongs to one of these.

```json
{ "items": [
    { "id": "0193b1c2-80ca-7d35-8b9e-5ad84d826209", "ref": "class-4a", "name": "فصل رابعة ابتدائي",
      "kind": "class", "parent_ref": "svc-primary", "study_year": 4 },
    { "id": "servants-0193b1c2-7f10-7a11-8c00-2b3c4d5e6f70", "ref": "svc-primary:servants",
      "name": "خدام خدمة ابتدائي", "kind": "servants", "parent_ref": "svc-primary", "study_year": null } ],
  "next_cursor": null }
```

- An assignment on a service lists the service and every active class under it.
- The priest gets every cohort of the church.
- `kind: servants` appears for a service leader with `follow_servants`, and for the priest (one
  per service): the servants of that service ([A13](#a13-servants-follow-up-service-leader-and-priest)).
- Map `ref` to your own cohort; send `id` to the cohort routes.

## A4. The servant's own notebook

The servant has his own notebook in Church Admin, on the "servant" program. It uses the
**same calls as the makhdoum app**, on his own `profile_id` (the makhdoum app's guide and
`docs/api/README.md` describe them in full):

| Screen part | Call |
| --- | --- |
| Today, or any day | `GET /v1/profiles/{id}/days/{day}`: draw the screen only from this answer |
| Mark an item | `POST /v1/profiles/{id}/days/{day}/marks` with `op_id`, `item`, `value`: answers the updated day |
| Week strip | `GET /v1/profiles/{id}/days?from=&to=` (at most 93 days) |
| Tree, level, streak | `GET /v1/profiles/{id}/progress` |
| Medals | `GET /v1/profiles/{id}/medals` |
| His rule (who set it, the next one) | `GET /v1/profiles/{id}/rule` |
| Confession and communion | `POST /v1/profiles/{id}/sacraments` with `op_id`, `kind`, `date` |
| Items, levels, tree stages | `GET /v1/programs/{program_id}`, cached with `ETag` / `If-None-Match` (304) |
| Notifications list, unread counter | `GET /v1/profiles/{id}/inbox`, `POST …/inbox/{item}/read` |
| Which notifications he gets | `GET` / `PUT /v1/profiles/{id}/notification-prefs`, `GET` / `PUT …/item-reminders` |
| «مين بيتابعني» (who follows me) | `GET /v1/profiles/{id}/followers` |
| Open my notebook in the makhdoum app | `POST /v1/profiles/{id}/claim-code` |

Specific to Church Admin:

- **Pushes for his own notebook** (level up, medal, rule changed, reminders) do not go to his
  phone from the Core. They reach your `coreEvents` function as `push.send` and you send them
  ([B11](#b11-the-other-direction-the-coreevents-function)). Every one is also in his inbox.
  Do not call `POST /v1/devices`: it is the makhdoum app's (403 for Church Admin).
- **Who follows me:** everyone whose assignment reaches him now (for a servant: the priest and
  his service leader), with their permissions and when each last looked.

  ```json
  { "items": [ { "name": "القس يوحنا فايز", "role": "priest", "permissions": ["set_rule", "view"],
                 "last_viewed_at": "2026-11-30T15:24:15.385Z" } ],
    "next_cursor": null }
  ```

  `role` is `priest`, `service_leader` or `servant`; `last_viewed_at` is null when he never looked.
- **A servant who is also a parent** has a separate makhdoum app account. To open his servant
  notebook there too, Church Admin shows him a code:

  `POST /v1/profiles/{id}/claim-code` with `{ "op_id": "<uuid>" }`

  ```json
  { "code": "YN6F-CUHC", "expires_at": "2026-11-30T15:34:15.288Z" }
  ```

  The code works once, for 10 minutes, and only on his own profile from a Church Admin
  session (403 otherwise). He types it in the makhdoum app's «عندي كود».

## A5. Class follow-up: the class list

`GET /v1/cohorts/{cohort_id}/summary`: one row per member the caller follows (within his
scope), from the cohort and the classes under it. Join on `person_ref` with your names.

```json
{ "cohort_id": "0193b1c2-80ca-7d35-8b9e-5ad84d826209",
  "day": "2026-12-01",
  "items": [
    { "person_ref": "5512", "linked": true, "marked_today": true, "complete_days_7d": 5,
      "streak": 9, "level": 1, "part": 2, "needs_encouragement": false,
      "tree_thirst_state": "watered", "last_communion": "2026-11-22" },
    { "person_ref": "5520", "linked": true, "marked_today": false, "complete_days_7d": 1,
      "streak": 0, "level": 1, "part": 1, "needs_encouragement": true,
      "tree_thirst_state": "last_day", "last_communion": null },
    { "person_ref": "5530", "linked": false, "marked_today": false, "complete_days_7d": 0,
      "streak": 0, "level": 1, "part": 1, "needs_encouragement": false,
      "tree_thirst_state": "none", "last_communion": null },
    { "person_ref": "core:0193b1c2-9a41-7e22-b310-4c5d6e7f8091", "linked": true, "marked_today": true,
      "complete_days_7d": 3, "streak": 2, "level": 1, "part": 1, "needs_encouragement": false,
      "tree_thirst_state": "watered", "last_communion": null } ] }
```

| Field | Show |
| --- | --- |
| `day` | Today in Cairo, the day `marked_today` refers to |
| `linked` | `false`: «لسه مفعّلش الأبلكيشن». The other fields carry no real progress then |
| `marked_today` | Marked something today (a mark taken back to 0 is not a mark) |
| `complete_days_7d` | Complete days among the last 7 |
| `streak`, `level`, `part` | As the person sees them |
| `needs_encouragement` | «محتاج تشجيع» (only for linked people) |
| `tree_thirst_state` | `none`, `watered`, `thirsty`, `wilting`, `last_day` («النهارده آخر يوم لشجرته»), `dead` |
| `last_communion` | The latest communion date, from any source, or null |

- A row whose `person_ref` starts with `core:` is someone who joined this class from a class
  link ([A9](#a9-link-requests-and-class-invite-links)) and is **not in Church Admin**. You have
  no name for him. Show him as «انضم من الأبلكيشن» (or leave him out of name lists).
- A member whose notebook is switched off is still listed; his person routes answer
  403 `feature_disabled`.
- Archived people (deleted in Church Admin) are left out.
- Every row read is written to the access log ([A14](#a14-privacy-what-is-logged)).

## A6. A person's notebook: summary, days, medals

The «كراسة» button on a person's page. `ref` is his `person_ref`. All read-only: a servant
never marks for anyone.

`GET /v1/people/{ref}/summary`

```json
{ "person_ref": "5512", "linked": true, "stage": "primary", "level": 1, "part": 2,
  "streak": 9, "longest_streak": 21,
  "tree": { "stage": 3, "thirsty": false, "thirst_state": "watered", "thirst_level": 1 },
  "complete_days_7d": 5, "complete_days_30d": 19, "medals": 2,
  "last_confession": "2026-10-30", "last_communion": "2026-11-22", "needs_encouragement": false,
  "contact": { "birth_date": "2015-03-14", "phone": null, "father_phone": null, "mother_phone": null } }
```

- `linked: false`: «لسه مفعّلش الأبلكيشن»; every other field is null.
- `contact` is optional: the birth date, and the numbers the person wrote when joining from a
  class link. Numbers that came from Church Admin are never kept as numbers (they show null):
  you already hold them. Show what is there.
- **404 `person_not_synced`**: the person has not reached the Core yet (or is archived): «لسه
  بيتجهز، جرّب بعدين».

`GET /v1/people/{ref}/days?from=2026-11-25&to=2026-12-01`: «آخر ٧ أيام» (at most 93 days).

```json
{ "items": [ { "day": "2026-11-25", "complete": true, "marked": true },
             { "day": "2026-11-26", "complete": false, "marked": true },
             { "day": "2026-11-27", "complete": false, "marked": false } ] }
```

`GET /v1/people/{ref}/days/{day}`: one day, the same shape as his own day screen, with
`editable: false` always (the items list is cut short here).

```json
{ "day": "2026-12-01", "editable": false,
  "items": [ { "key": "prayer_prime", "type": "check", "target": 1, "value": 1, "core": true },
             { "key": "bible", "type": "count", "target": 2, "value": 1, "core": true },
             { "key": "metanoia", "type": "count", "target": 12, "value": 12, "core": false } ],
  "complete": false,
  "progress": { "streak": 9, "longest_streak": 21, "level": 1, "part": 2, "complete_days": 47,
                "days_needed": 120,
                "tree": { "stage": 3, "shape": "sprout", "shape_part": 1, "shape_parts": 3,
                          "endures_days": 7, "days_on_tree": 3, "next_stage_from": 5,
                          "thirst": { "level": 1, "state": "watered", "hours": null, "since": null, "dies_at": null },
                          "thirsty": false, "fruits": 0, "branches": 0, "dead": false,
                          "planted_on": "2026-11-20" } } }
```

Item labels and icons are in the app, looked up by `key` (from the program).

`GET /v1/people/{ref}/medals`: his medals, earned and locked with progress. No sharing.

```json
{ "earned": [ { "key": "streak_7", "category": "streak", "grade": "bronze", "awarded_on": "2026-11-21" } ],
  "locked": [ { "key": "complete_50", "category": "complete_days", "grade": "silver",
                "condition": { "type": "complete_days", "at_least": 50 },
                "progress": { "value": 47, "goal": 50 } } ] }
```

## A7. The rule and the level

The «القانون» button on the person's notebook and on Servants follow-up.

`GET /v1/people/{ref}/rule` (needs `view`): the rule in force today, who set it, the items the
stage offers, and the next rule already set. `weekdays` always has seven entries (0 = Sunday);
two are shown here.

```json
{ "source": "personal",
  "set_by": { "kind": "account", "name": "بيشوي سمير حنا" },
  "effective_date": "2026-11-22",
  "weekdays": [
    { "weekday": 0, "items": [ { "key": "prayer_prime", "type": "check", "target": 1, "core": true },
                               { "key": "bible", "type": "count", "target": 3, "core": true } ] },
    { "weekday": 6, "items": [ { "key": "prayer_prime", "type": "check", "target": 1, "core": true } ] } ],
  "offered_items": [ { "key": "prayer_prime", "type": "check", "target": 1, "core": true },
                     { "key": "bible", "type": "count", "target": 2, "core": true },
                     { "key": "metanoia", "type": "count", "target": 12, "core": false } ],
  "upcoming": null }
```

- `source: "program"` with `set_by.kind: "program"` (name null): the stage's own rule.
  `source: "personal"`: a servant or the priest set it; `set_by.name` is his name.
- `offered_items`: the **only** items a rule may hold, with their default targets.
- `upcoming`: the next rule already set to start after today (`effective_date`, `set_by`,
  `weekdays`), or null. Show «قانون جديد من …».

`PUT /v1/people/{ref}/rule` (needs `set_rule`): a new rule from a date, today or later. All
seven weekdays, each with the items that apply and their targets (an empty list: nothing that
day).

```json
{ "op_id": "0de13556-957d-49c3-b3aa-91e9d1bc8da2",
  "effective_date": "2026-12-01",
  "weekdays": [
    { "weekday": 0, "items": [ { "key": "prayer_prime", "target": 1 }, { "key": "bible", "target": 3 } ] },
    { "weekday": 1, "items": [ { "key": "prayer_prime", "target": 1 }, { "key": "bible", "target": 3 } ] },
    { "weekday": 2, "items": [ { "key": "prayer_prime", "target": 1 }, { "key": "bible", "target": 3 } ] },
    { "weekday": 3, "items": [ { "key": "prayer_prime", "target": 1 }, { "key": "bible", "target": 3 } ] },
    { "weekday": 4, "items": [ { "key": "prayer_prime", "target": 1 }, { "key": "bible", "target": 3 } ] },
    { "weekday": 5, "items": [ { "key": "prayer_prime", "target": 1 }, { "key": "bible", "target": 3 } ] },
    { "weekday": 6, "items": [ { "key": "prayer_prime", "target": 1 } ] } ] }
```

- The answer is the same shape as the `GET`. A rule that starts after today shows in
  `upcoming`; the rule in force today is unchanged until then. Past days keep their rule.
- The person is notified («قانونك الروحي اتجدد»), and the change is written to the access log.
- 422 `validation_failed`: `effective_date` before today, a weekday twice or missing, or an
  item that is not in `offered_items` (field `weekdays`).
- 403 without `set_rule` (a service leader, or a servant without it).
- The same `op_id` again changes nothing.

`PUT /v1/people/{ref}/level` (needs `set_rule`): the level and part by hand.

```json
{ "op_id": "ee128ade-3840-413e-a6ca-6e7a15a0739a", "level": 2, "part": 1 }
```

```json
{ "level": 2, "part": 1, "level_since": "2026-12-02", "complete_days": 0, "days_needed": 120 }
```

The new part starts **tomorrow** (`level_since`) with 0 complete days. A level or part the
program does not have is 422 (field `level`). The person is notified.

## A8. Encouragement

`POST /v1/cohorts/{cohort_id}/encourage` (needs `view` on the cohort): a push and an inbox
item in the makhdoum app, signed with the servant's name. Send **either** `person_refs`
**or** `all_needing: true` (both or neither: 422, field `person_refs`).

```json
{ "op_id": "c4d05109-1b32-4202-860b-6d30ac30dab1",
  "person_refs": ["5512", "5530"],
  "text": "وحشتنا يا بطل، مستنيينك" }
```

```json
{ "sent": ["5512"], "skipped": [ { "person_ref": "5530", "reason": "not_linked" } ] }
```

- `text`: up to 200 characters of his own words. Without `text`, the stage's encouragement
  template is used.
- `all_needing: true`: every member he follows with `needs_encouragement: true`.
- `skipped.reason`: `not_linked` (has not activated the app) or `outside_assignment`.
- **5 sends a day** per servant (a 24-hour window), then 429 `rate_limited`. The same `op_id`
  again answers the first result, sends nothing and does not count.
- Not available on a `servants` cohort.

## A9. Link requests and class invite links

A guardian (or the person) links an account to a person in the makhdoum app. The class servant
reviews it here. Needs `view` on the cohort, or the priest.

`GET /v1/cohorts/{cohort_id}/link-requests`: what was typed next to what Church Admin holds,
for the members he follows (within his scope).

```json
{ "items": [
    { "id": "01a22d0e-817b-7224-821f-61526914a6d8", "state": "provisional", "tier": "high",
      "twin": false, "source": "join",
      "typed": { "name": "مينا عادل فهيم", "birth_date": "2015-03-14" },
      "held": [ { "person_ref": "5512", "name": "مينا عادل فهيم", "birth_date": "2015-03-14",
                  "phone_matches": "father" } ],
      "created_at": "2026-11-30T15:24:15.099Z", "written": null },
    { "id": "01a22d0e-819d-7b1f-a9f6-59263892b673", "state": "pending", "tier": "medium",
      "twin": false, "source": "join",
      "typed": { "name": "كيرلس نبيل سمعان", "birth_date": "2015-03-14" },
      "held": [ { "person_ref": "5520", "name": "كيرلس نبيل سمعان", "birth_date": "2015-03-14",
                  "phone_matches": null } ],
      "created_at": "2026-11-30T15:24:15.133Z", "written": null } ],
  "next_cursor": null }
```

| Field | Meaning |
| --- | --- |
| `state` | `provisional`: already linked, confirm or reject. `pending`: waits for you before it links |
| `tier` | How well the suggested person matches: `high`, `medium`, `weak` (no one suggested) |
| `twin` | Matched among twins by the first name |
| `source` | `join` (typed data), `sibling` (the guardian accepted a sibling suggestion) |
| `held` | What Church Admin holds; several entries: choose one. `phone_matches`: whose number in Church Admin the typed phone is (`self`, `father`, `mother`, or null) |

- `POST /v1/link-requests/{id}/approve` with `{ "op_id": "…" }` confirms a provisional link
  or links a pending one. When `held` has several people, add `"person_ref": "5520"`. The
  person linked must be one he follows (403 otherwise); a `person_ref` not among the proposed
  people is 422 (field `person_ref`), and one the Core does not hold is 404 `person_not_synced`.
- `POST /v1/link-requests/{id}/reject` with `{ "op_id": "…" }` removes a provisional link and
  deletes the marks made during it (from the class list too).
- `POST /v1/cohorts/{cohort_id}/link-requests/approve-all` with `{ "op_id": "…" }` confirms
  every provisional high-tier link of the people he follows: `{ "approved": 3 }`.
- Approving an approved request (or rejecting a rejected one) answers it unchanged; the
  opposite decision afterwards is 409 `conflict`.
- Both answers are the request in the list's shape.
- Servants of the class get a push `coreLinkRequest` when a request waits (at most once an
  hour per class).

**Class invite link.** `POST /v1/cohorts/{cohort_id}/invite` with `{ "op_id": "…" }`:

```json
{ "token": "eyJ0IjoiMDE5…", "expires_at": "2026-12-31T09:00:00.000Z" }
```

Put the token in a link or QR code that opens the makhdoum app's join form (the link's format
is agreed with the makhdoum app). It works for 30 days; each call makes a new one. A join that
carries it is matched inside this class only. **The link is the servant's approval:** a person
who fills the form from it joins the class at once, without a request in this list. If he is
not a person Church Admin holds, he becomes a `core:` person ([A5](#a5-class-follow-up-the-class-list)).
Share it only with the class.

## A10. Edit requests

A person asks to change their data from the makhdoum app («اطلب تعديل بياناتك»). The servant
decides here («تعديل بيانات»).

`GET /v1/cohorts/{cohort_id}/edit-requests`: the waiting requests, oldest first, of the people
he follows **within his scope** (a boys' servant does not see a girl's), or every one for the
priest. Each request read is written to the access log.

```json
{ "items": [
    { "id": "01a22d0e-8360-7a6d-a00d-f88aec2a108e", "person_ref": "5512",
      "display_name": "مينا عادل فهيم", "state": "pending",
      "changes": { "study_year": 5, "father_phone": "+201112345678" },
      "current": { "name": "مينا عادل فهيم", "gender": "male", "birth_date": "2015-03-14",
                   "study_year": 4, "father_phone": null, "mother_phone": null },
      "note": "نجحت وطلعت خامسة", "applied_in": null, "reason": null,
      "created_at": "2026-11-30T15:24:15.584Z" } ] }
```

- `changes`: only the fields asked for, among `name`, `birth_date`, `gender`, `study_year`,
  `phone`, `father_phone`, `mother_phone` (numbers as `+201XXXXXXXXX`; `null` clears the
  father's or mother's).
- `current`: what the Core holds. Numbers from Church Admin show null (the Core keeps no
  numbers of yours): compare with your own record.

`POST /v1/edit-requests/{id}/approve` with `{ "op_id": "…" }`, or
`POST /v1/edit-requests/{id}/reject` with `{ "op_id": "…", "reason": "كلمني الأول" }`
(`reason` optional, up to 300 characters; the person sees it). Both answer the request.

What an approval does depends on whose person it is, in `applied_in`:

| `person_ref` | `applied_in` | What happens |
| --- | --- | --- |
| A Church Admin person (`5512`) | `church_admin` | **The Core does not change your record.** Your backend receives `person.update_requested` with the values ([B11](#b11-the-other-direction-the-coreevents-function)), applies them to the person, and its next sync of the person brings the change to the Core |
| `core:<uuid>` | `core` | Changed in the Core at once |

- 403 for a person he does not follow; 404 for an unknown request.
- The same decision again answers it unchanged; the opposite is 409 `conflict`.
- The person is told by push either way. Servants of the person's classes get `coreEditRequest`
  when a request arrives (at most once an hour per class; the push is per class, so a servant
  may find no request within his own scope).
- An approved new `study_year` does not move the person to another stage: the stage follows
  the class.

## A11. The library

Books are Google Drive links. The Core keeps the link and its details, never the file.

**The priest adds a book:** `POST /v1/library/books` (403 for a servant who is not the priest).

```json
{ "op_id": "77f0eec6-b5cf-421b-8010-e25a3cea59d5",
  "title": "بستان الرهبان", "author": "آباء البرية", "category": "سير القديسين", "pages": 240,
  "note": "اقرأوا فصل كل يوم",
  "drive_url": "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing",
  "stages": [],
  "notify": true,
  "notify_text": "كتاب جميل للصوم، اقروه سوا" }
```

```json
{ "id": "974ccde4-878f-4ec5-a198-bd4e7ede2b70", "title": "بستان الرهبان", "author": "آباء البرية",
  "category": "سير القديسين", "pages": 240, "note": "اقرأوا فصل كل يوم",
  "drive_url": "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing",
  "drive_file_id": "1AbCdEfGhIjKlMnOpQrStUvWxYz", "stages": [], "added_at": "2026-11-30T15:24:15.516Z",
  "opened_count": 0, "finished_count": 0, "notify_text": "كتاب جميل للصوم، اقروه سوا" }
```

| Field | Rule |
| --- | --- |
| `title` | Required, up to 200 characters. `author` (200), `category` (100), `pages` (1-10000), `note` (500) are optional |
| `drive_url` | One Google Drive **file** over https: `drive.google.com/file/d/…`, `open?id=`, `uc?id=`, or `docs.google.com/…/d/…`. A folder or another site is 422 (field `drive_url`). The Core never opens the link: the priest must share it with "anyone with the link" |
| `stages` | Empty or absent: the whole church. Otherwise the stages that see it: `primary`, `prep`, `secondary`, `university`, `servant` (an unknown one is 422) |
| `notify` | `true` sends a push to its readers (default `false`) |
| `notify_text` | What the push says, after the reader's first name, up to 200 characters. Absent: «في كتاب جديد في المكتبة» |

The same `op_id` again adds nothing more.

**The priest removes a book:** `DELETE /v1/library/books/{book_id}` (204). It leaves every
shelf; its readings are kept. Removing it again is 204 too. 403 for a servant.

**Every servant lists them:** `GET /v1/library/books`: every book, newest first, in the shape
above, with `opened_count` and `finished_count` (counts only, never who read). **403
`feature_disabled`** when the library is off everywhere he serves (for the priest: in the
whole church): hide the screen.

## A12. The servants' points board

«ترتيب الفصل». `GET /v1/leaderboard?study_year=4&period=year` (`period`: `year`, since the last
Nayrouz, or `month`; both parameters optional).

```json
{ "study_year": 4, "period": "year", "from": "2026-09-11", "to": "2026-12-01",
  "study_years": [3, 4, 8],
  "rules": { "mark": 1, "complete_day": 2, "finished_book": 10 },
  "items": [
    { "rank": 1, "name": "مينا عادل", "points": 74, "me": false,
      "parts": { "items_done": 40, "items_points": 40, "complete_days": 12, "complete_days_points": 24,
                 "books": 1, "books_points": 10 },
      "person_ref": "5512" },
    { "rank": 2, "name": "جورج سامي", "points": 61, "me": false,
      "parts": { "items_done": 35, "items_points": 35, "complete_days": 8, "complete_days_points": 16,
                 "books": 1, "books_points": 10 },
      "person_ref": null } ] }
```

- `study_years`: the school years (1-18) of the people he follows (within his scope) whose
  board is on; the priest gets every year. Without `study_year`, the first of them is shown.
- One board per school year of the church: everyone of that year who uses the app (servants
  are on no board), highest first. Equal points share a place (1, 2, 2, 4).
- `name` is the first two names. `person_ref` is set only on the rows of people he follows
  (open «صفحة المخدوم» with it); `null` for the others. Those rows are written to the access log.
- `parts` says where the points come from; `rules` what each thing is worth. No attendance yet.
- A year he follows nobody in: 403 `forbidden`. A year where the board is off for the people he
  follows: 403 `feature_disabled`. A wrong `study_year` or `period`: 422.
- Nobody to show: `study_year: null`, `rules: null`, `items: []`.

## A13. Servants follow-up (service leader and priest)

For a holder of `follow_servants` on a service, and for the priest. The cohort with
`kind: servants` from `GET /v1/cohorts` works with the same calls as a class:

- `GET /v1/cohorts/servants-<service id>/summary`: one row per servant assigned under that
  service (the caller himself left out), same fields as [A5](#a5-class-follow-up-the-class-list).
- `GET /v1/people/{ref}/summary`, `/days`, `/days/{day}`, `/medals`, `/rule` on a servant.
- `PUT /v1/people/{ref}/rule` and `/level` on a servant: **the priest only**. The service
  leader views only (403).
- Encouragement, link requests and edit requests do not apply to a `servants` cohort.

The servant sees, in «مين بيتابعني», that the priest and his leader follow him ([A4](#a4-the-servants-own-notebook)).

## A14. Privacy: what is logged

Every read of someone else's data is written to the Core's access log, which nobody can change
or delete through the API. The person sees his followers and when each last looked
(`GET /v1/profiles/{id}/followers` in the makhdoum app, and in [A4](#a4-the-servants-own-notebook)
for a servant).

| Call | Logged for |
| --- | --- |
| `GET /v1/cohorts/{id}/summary` (also a `servants` cohort) | Each person listed |
| `GET /v1/people/{ref}/summary`, `/days`, `/days/{day}`, `/medals`, `/rule` | That person |
| `PUT /v1/people/{ref}/rule`, `PUT …/level` | That person (as a change) |
| `GET /v1/cohorts/{id}/edit-requests` | Each person whose request is listed |
| `GET /v1/leaderboard` | Each row that carries a `person_ref` |

So: load a person's notebook when the servant opens it, not in the background, and do not
prefetch every person of a class.

Never shown to anyone but the owner: personal writings. Followers get progress only.

## A15. Features that are off

The Core can switch features off for the church, a stage or a service (from the dashboard). A
feature that is off for the makhdoum is hidden from his servants too.

| Where | When off |
| --- | --- |
| The servant's own profile | `features` in `GET /v1/profiles` lacks it; its routes answer 403 `feature_disabled` |
| `GET /v1/people/{ref}/…` | The notebook is off for that person: 403 `feature_disabled`. He still appears in the class list |
| `GET /v1/leaderboard` | Only people with the board are on it; a year where none of the people he follows has it: 403 `feature_disabled` |
| `GET /v1/library/books` | Off everywhere he serves (the whole church for the priest): 403 `feature_disabled`. Adding and removing stay open to the priest |

On 403 `feature_disabled`: hide that screen or button, do not show an error.

## A16. Endpoints per screen

| Screen | Who sees it | Calls |
| --- | --- | --- |
| Sign-in (after your own) | Every approved user | `POST /v1/auth/exchange`, `POST /v1/auth/refresh`, `POST /v1/auth/sign-out` |
| App start | Every user | `GET /v1/profiles`, `GET /v1/cohorts`, `GET /v1/programs/{program_id}` |
| My notebook (new home tab) | Every user | `GET /v1/profiles/{id}/days/{day}`, `POST …/days/{day}/marks`, `GET …/days?from=&to=`, `GET …/progress`, `GET …/medals`, `GET …/rule`, `POST …/sacraments` |
| My notifications and settings | Every user | `GET …/inbox`, `POST …/inbox/{item}/read`, `GET`/`PUT …/notification-prefs`, `GET`/`PUT …/item-reminders` |
| Who follows me | Every user | `GET /v1/profiles/{id}/followers` |
| Open my notebook in the makhdoum app | Every user | `POST /v1/profiles/{id}/claim-code` |
| Class follow-up (class or service page) | `view` on the cohort, priest | `GET /v1/cohorts/{id}/summary` |
| Encourage | `view` on the cohort, priest | `POST /v1/cohorts/{id}/encourage` |
| Makhdoum notebook (person page) | Follows the person | `GET /v1/people/{ref}/summary`, `GET …/days?from=&to=`, `GET …/days/{day}`, `GET …/medals` |
| Rule | Read: follows the person. Change: `set_rule`, priest | `GET`/`PUT /v1/people/{ref}/rule`, `PUT /v1/people/{ref}/level` |
| Link requests (class page, with a counter) | `view` on the cohort, priest | `GET /v1/cohorts/{id}/link-requests`, `POST /v1/link-requests/{id}/approve`, `POST …/reject`, `POST /v1/cohorts/{id}/link-requests/approve-all` |
| Class invite link / QR | `view` on the cohort, priest | `POST /v1/cohorts/{id}/invite` |
| Edit requests | `view` on the cohort, priest | `GET /v1/cohorts/{id}/edit-requests`, `POST /v1/edit-requests/{id}/approve`, `POST …/reject` |
| Servants follow-up | `follow_servants`, priest | `GET /v1/cohorts` (`kind: servants`), `GET /v1/cohorts/servants-{service id}/summary`, the person routes |
| Library | Every servant (list); the priest (add, remove) | `GET /v1/library/books`, `POST /v1/library/books`, `DELETE /v1/library/books/{id}` |
| Points board | Follows someone; priest | `GET /v1/leaderboard?study_year=&period=` |

## A17. Errors and what the app shows

| Status | Code | What the app does |
| --- | --- | --- |
| 400 | `bad_request` | A bug in the app: log it |
| 401 | `unauthenticated` | Exchange again; if that fails too, the new screens show «حسابك لسه بيتجهز» |
| 401 | `token_expired` | Refresh, store both tokens, retry once |
| 403 | `forbidden` | Hide the action; reload `GET /v1/cohorts` (assignments may have changed) |
| 403 | `user_not_provisioned` | «حسابك لسه بيتجهز» |
| 403 | `feature_disabled` | Hide the screen or button |
| 404 | `not_found` | Reload the list |
| 404 | `person_not_synced` | «لسه بيتجهز، جرّب بعدين» |
| 409 | `conflict` | The request was already decided the other way: reload |
| 422 | `validation_failed` | `details.fields` names each wrong field |
| 429 | `rate_limited` | Wait `details.retry_after_seconds` |
| 500 | `internal_error` | «حصلت مشكلة»; quote `request_id` |

---

# Part B: Church Admin's backend

Server to server. Church Admin is the source of people, classes and assignments; the Core is
the source of spiritual data. Two doors:

| Direction | Door | What passes |
| --- | --- | --- |
| Church Admin → Core | `/v1/integration/*`, with the integration key | Cohorts, people, users, memberships and assignments, sacrament dates, the nightly reconciliation |
| Core → Church Admin | One HTTPS Cloud Function you host, `coreEvents` | Pushes for servants, «activated» marks, sacrament dates, approved edit requests |

## B1. The rules of the sync

- **Base URL:** the Core's address for the environment, plus `/v1/integration/...`.
- **Auth:** header `X-Integration-Key: <key>` on every call. Never a user session, and the key
  is never in the app. A missing or wrong key is `401 unauthenticated`. The key speaks for one
  church.
- **Every call is a `PUT` of the full record** with its `updated_at` (ISO 8601, UTC, for
  example `2026-11-21T09:30:00Z`). Send the whole record each time, not the changed fields.
- **`updated_at` is the time of the record's last change in Church Admin**, not the time you
  send. The Core applies a record only when its `updated_at` is **later** than the last one it
  accepted for that `ref`. The same or an older one changes nothing and answers
  `"applied": false, "state": null`. So:
  - repeating a call is always safe: retry freely, and resend everything when unsure;
  - **a deletion must carry a newer `updated_at`** than the record it deletes (the time of the
    deletion). Sent with the old `updated_at`, it is ignored (`applied: false`) and the record
    stays.
- **Order does not matter.** A user, membership, assignment or sacrament date that points to a
  person or cohort the Core does not hold yet answers **202** (`waiting_for_person` or
  `waiting_for_cohort`) and is applied the moment that record arrives. A class may arrive
  before its service.
- **Refs** (your ids, and Firebase uids) use letters, digits and `_ . : -`, up to 128
  characters. A ref outside that answers 404 `not_found`.
- **Deletion:** `deleted: true` (with a newer `updated_at`). A person or cohort is archived
  (its spiritual data is kept); an assignment is removed at once. Sending the record again
  later without `deleted` brings it back.
- **Rate:** 1200 calls a minute for the church. Pace the first migration below that.

Headers on every call: `X-Integration-Key: <key>` and `Content-Type: application/json`.

## B2. Cohorts

`PUT /v1/integration/cohorts/{ref}`: a service, class or group.

```json
{ "name": "فصل رابعة ابتدائي", "kind": "class", "parent_ref": "svc-primary",
  "study_year": 4, "updated_at": "2026-11-21T09:00:00Z" }
```

```json
{ "ref": "class-4a", "applied": true, "state": "active" }
```

| Field | Rule |
| --- | --- |
| `name` | Required, up to 200 characters |
| `kind` | `service`, `class` or `group` |
| `parent_ref` | The parent service's ref, or null. It may arrive later |
| `study_year` | 1-6 primary, 7-9 prep, 10-12 secondary, 13-18 university, or null. It sets the stage (the spiritual program) of the members. A class without one takes its service's |
| `deleted` | `true` archives it: it grants nothing and stops covering the classes under it |

Changing a cohort's `study_year` (or moving a class to another service) moves its members, and
those of the classes under it that take its year, to that year's stage. A servant stays on the
"servant" program. `state` is `active` or `archived`.

## B3. People

`PUT /v1/integration/people/{ref}`: every person (makhdoumeen, servants, the priest).

```json
{ "name": "مينا عادل فهيم", "gender": "male", "birth_date": "2015-03-14",
  "study_year": 4, "family_ref": "fam-1",
  "phones": { "self": [], "father": ["01012345678"], "mother": ["+201112345678"] },
  "updated_at": "2026-11-21T09:00:00Z" }
```

```json
{ "person_ref": "5512", "applied": true, "state": "active" }
```

| Field | Rule |
| --- | --- |
| `name` | Required, up to 200 characters |
| `gender` | `male`, `female` or null. Used by the servants' scope (boys or girls) |
| `birth_date` | `YYYY-MM-DD` or null. Used for linking |
| `study_year` | As for cohorts, or null. A new person starts on his year's stage; his class's membership decides after that. Used by the servants' scope |
| `family_ref` | Your family id: joins brothers and sisters (sibling suggestions, twins) |
| `phones` | Lists of numbers in any written form (Arabic digits, `+20`, `0020`, `01…`). The Core keeps only a keyed hash of each, for matching; numbers that are not Egyptian mobiles are dropped |
| `address` | Accepted and dropped: addresses stay in Church Admin |
| `deleted` | `true` archives the person: the data is kept, he leaves every list, and his routes answer 404 `person_not_synced` |

Users, assignments and sacrament dates that waited for this person are applied in the same
call. `state` is `active` or `archived`.

## B4. Users

`PUT /v1/integration/users/{uid}`, keyed by the **Firebase uid** of the Church Admin user (what
the Core sees in his ID token), not Church Admin's own user id.

```json
{ "person_ref": "900", "email": "servant@example.test", "state": "approved",
  "updated_at": "2026-11-21T09:00:00Z" }
```

```json
{ "uid": "k2Jd9sQx0aT1", "applied": true, "state": "provisioned" }
```

| Field | Rule |
| --- | --- |
| `person_ref` | The person this user is |
| `state` | `approved`, `pending` or `disabled`. **Only `approved` can sign in to the Core** |
| `email` | Accepted and dropped: the Core keeps no email |
| `admin` | Optional, `true` when the user holds Church Admin's admin permission: he may use the dashboard (core-admin) |

Answers:

| HTTP | `state` | Meaning |
| --- | --- | --- |
| 200 | `provisioned` | His account exists and opens his person's profile, on the "servant" program. He can sign in now |
| 202 | `waiting_for_person` | His person has not arrived: kept, and provisioned when `PUT /people/{person_ref}` arrives |
| 200 | `disabled` | Any state but `approved`: the account is disabled and every session ends |

Linking a user to a different person moves his own profile to the new person. Until this call
has run with `approved`, his sign-in answers **403 `user_not_provisioned`**
([A1](#a1-sign-in-and-the-session)).

## B5. Memberships, servant assignments and the priest

`PUT /v1/integration/assignments/{ref}`: one endpoint, three kinds.

**A makhdoum in a cohort** (puts him on the cohort's stage):

```json
{ "kind": "membership", "person_ref": "5512", "cohort_ref": "class-4a",
  "updated_at": "2026-11-21T09:00:00Z" }
```

**A servant on a cohort** (on a service, it covers every class under it), limited by `scope`:

```json
{ "kind": "servant", "person_ref": "900", "cohort_ref": "class-4a",
  "scope": { "gender": "male", "study_year": null },
  "permissions": ["view", "set_rule"], "updated_at": "2026-11-21T09:00:00Z" }
```

**The priest's role** (everyone in the church, no cohort):

```json
{ "kind": "priest", "person_ref": "902", "updated_at": "2026-11-21T09:00:00Z" }
```

```json
{ "ref": "a-900", "applied": true, "state": "active" }
```

| Field | Rule |
| --- | --- |
| `kind` | `membership`, `servant` or `priest` |
| `person_ref` | The member, the servant or the priest |
| `cohort_ref` | Required for `membership` and `servant` (422 without it); not sent for `priest` |
| `scope` | A servant's only: `gender` (`male`, `female` or null for both) and `study_year` (or null for all). Checked against the person's own `gender` and `study_year` |
| `permissions` | A servant's: any of `view` (follow progress), `set_rule` (change the rule and level), `follow_servants` (view the servants of the cohorts under it). **Send them every time: a servant assignment without permissions grants nothing.** The priest always has `view` and `set_rule` |
| `deleted` | `true` removes the permission at once (with a newer `updated_at`) |

`state`: `active`, `removed` (with `deleted: true`), or `waiting_for_person` /
`waiting_for_cohort` (both 202; nothing is granted until it applies).

Typical permissions: a class servant `["view", "set_rule"]`; a service leader who follows the
servants `["follow_servants"]`, or `["view", "follow_servants"]` to also follow the makhdoumeen.

## B6. Confession and communion dates

`PUT /v1/integration/people/{ref}/sacraments`: the confession and communion dates Church Admin
holds for the person (all of them, or only the new ones; up to 500 per call). No `updated_at`:
a date is a fact.

```json
{ "sacraments": [ { "kind": "confession", "date": "2026-11-20" },
                  { "kind": "communion", "date": "2026-11-22" } ] }
```

- **200** `{ "person_ref": "5512", "added": 1, "waiting": false }`: `added` counts the dates
  the Core did not have. Sending the same dates again adds nothing.
- **202** `{ "person_ref": "5512", "added": 0, "waiting": true }`: the person has not arrived;
  the dates are kept and recorded when he does.
- Dates recorded in the app reach you as `sacrament.recorded` ([B11](#b11-the-other-direction-the-coreevents-function))
  and are never sent back. If your trigger sends them to the Core again, nothing changes.
- Sacrament dates are **not** part of the nightly reconciliation: to recover dates missed while
  the Core was down, send the person's dates again.

## B7. Answers and retries

| Answer | What the function does |
| --- | --- |
| `200` | Done. `applied` says whether anything changed |
| `202` | Done. The Core keeps it until what it points to arrives. A repeat of a waiting user or assignment answers `200` with `applied: false`: it is still kept. A repeat of waiting sacrament dates answers `202` again |
| `401 unauthenticated` | The key is wrong: fix the secret, do not retry |
| `404 not_found` | The ref in the path has characters outside `A-Za-z0-9_.:-` or is too long: fix it, do not retry |
| `409 conflict` | Reconciliation only: that `run_id` is finished, or was started for another kind. Start a new run |
| `422 validation_failed` | The record is malformed; `details.fields` names the field. Fix it, do not retry |
| `429`, `5xx`, timeout | Retry with backoff (Hasura's retry). The nightly reconciliation catches the rest |

## B8. The first migration

Send everything that exists, through the same endpoints, in this order:

1. Cohorts (services before classes is nicer, not required).
2. People.
3. Users.
4. Memberships.
5. Servant assignments and the priest's role.
6. Confession and communion dates, per person.

`scripts/church-admin-import.ts` in the Core repository does steps 1 to 5 from an export file
(`test/fixtures/church-admin-export.json` shows its shape, with invented people):

```
CORE_URL=https://api.staging.example INTEGRATION_API_KEY=... \
  npx ts-node --transpile-only scripts/church-admin-import.ts export.json
```

Then:

1. Compare `GET /v1/integration/counts` with Church Admin ([B10](#b10-counts)).
2. Run a reconciliation for each kind ([B9](#b9-the-nightly-reconciliation)): it must return no
   difference.
3. Sign in to Church Admin as a servant: `GET /v1/profiles` shows his profile on the `servant`
   stage, and `GET /v1/cohorts` his cohorts.
4. `POST /v1/admin/integration/ping` (with the integration key) to test your `coreEvents`
   function: it answers `{ "status": "delivered", "http_status": 200, "error": null }`
   (`skipped` when the Core has no URL for it yet; a ping is tried once, not retried).

## B9. The nightly reconciliation

Once a night, for each kind (`person`, `user`, `cohort`, `assignment`; memberships are
assignments), send every ref you hold with its `updated_at`, in pages of up to 1000:

`POST /v1/integration/reconcile`

```json
{ "run_id": "0193b1c2-0000-7000-8000-000000000001", "kind": "person",
  "items": [ { "ref": "5512", "updated_at": "2026-11-21T09:00:00Z" },
             { "ref": "5530", "updated_at": "2026-11-25T18:12:00Z" } ],
  "last_page": false }
```

```json
{ "missing": ["5530"], "stale": [], "extra": null, "done": false }
```

- `run_id`: a UUID you make, the **same for every page of one kind's run**, and a new one for
  each kind and each night. For users, `ref` is the Firebase uid.
- Each page answers `missing` (never arrived) and `stale` (older in the Core): send those
  records again with their `PUT`.
- The page with `"last_page": true` also answers `extra`: refs the Core holds that you did not
  send (deleted in Church Admin without `deleted: true`?), and `done: true`. A record you
  deleted with `deleted: true` is never `extra`, whether you send it or not.
- After resending, run the check again with a new `run_id` and `"after_resend": true` on its
  first page. A difference left then raises an alert on the Core's side.
- A page for a finished run, or for another kind than the run's first page, is 409.

## B10. Counts

`GET /v1/integration/counts`

```json
{ "people": 46, "users": 10, "cohorts": 11, "assignments": 47 }
```

Every record the Core has accepted, per kind: deleted ones included (archived in the Core, as
Church Admin keeps what it deletes), users in any state, and records still waiting (202).
Memberships count as assignments. Compare with Church Admin's totals counted the same way.

## B11. The other direction: the coreEvents function

One HTTPS Cloud Function in Church Admin's Firebase project receives every message from the
Core. The Core holds no Church Admin credentials and no device tokens: it only posts here.
Give the Core team its URL; both sides hold the shared secret.

### The request

`POST <your coreEvents URL>` with a JSON body and three headers:

| Header | Value |
| --- | --- |
| `X-Core-Event-Id` | The message id, the same as `id` in the body |
| `X-Core-Timestamp` | Unix seconds when this attempt was sent |
| `X-Core-Signature` | `sha256=` + hex HMAC-SHA256 of `"<timestamp>.<raw body>"` with the shared secret |

The body is always the same envelope:

```json
{ "id": "evt_0193b1c2-5f7a-7c3e-9a10-6d2e8f4b1a20",
  "type": "push.send",
  "occurred_at": "2026-11-29T10:00:00.000Z",
  "data": { } }
```

### What the function must do

1. **Verify the signature** on the raw body before parsing it, in constant time, and refuse a
   timestamp more than 5 minutes away from now. Answer `401` if either fails.
2. **Apply each `id` once.** The Core retries until it gets a 2xx, so a message can arrive more
   than once, always with the same `id` (and a new timestamp). Keep the ids you applied (a
   Firestore collection with a TTL of a few days is enough) and answer `200` to a repeat.
3. **Answer 2xx within 10 seconds.** Anything else, or no answer in time, is retried after 5 s,
   10 s, 20 s, 40 s … up to 8 attempts (about 11 minutes in all). Then the Core gives up and
   raises an alert on its side: that message is lost for you. Do the slow work (sending pushes)
   after recording the message, or in a queue.
4. **An unknown `type` is answered `200` and ignored**, so the Core can add types.
5. Messages may arrive out of order after retries. For `person.linked` and `person.unlinked`,
   keep the `occurred_at` you applied per person and ignore an older one.

```js
// Node, inside the HTTPS function. req.rawBody is the body as received.
const crypto = require('crypto');
function verified(req, secret) {
  const ts = Number(req.get('X-Core-Timestamp'));
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret)
    .update(`${ts}.${req.rawBody.toString('utf8')}`).digest('hex');
  const given = String(req.get('X-Core-Signature') || '');
  return expected.length === given.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}
```

### Types

#### `ping`

`data` is `{}`. Sent by `POST /v1/admin/integration/ping` to test the channel. Answer `200`.

#### `sacrament.recorded`

A makhdoum or a servant recorded a confession or communion in his own notebook. Dates that came
from Church Admin are never sent back; nothing is sent about a `core:` person.

```json
{ "person_ref": "5512", "kind": "confession", "date": "2026-11-20" }
```

Record it in the person's confession or communion history, as if a servant had entered it.
Your existing weekly confession reminder then covers it.

#### `person.linked` and `person.unlinked`

`person.linked`: an account was linked to this person's profile in the makhdoum app (a guardian,
or the person himself): he has activated the app. It comes for each link (a provisional one at
the join too, and again for a second guardian), so treat it as "set activated".

`person.unlinked`: no account opens the profile any more: a servant rejected its only link, or
its data was deleted from the app.

```json
{ "person_ref": "5512" }
```

Mark the person «مفعّل» (or clear the mark). Nothing else is sent: no name, no account. Nothing
is sent for a `core:` person.

#### `person.update_requested`

A person asked to change their data in the app and a servant approved it
([A10](#a10-edit-requests)). The person is yours, so the Core did not change it.

```json
{ "person_ref": "5512",
  "request_id": "01a22d0e-8360-7a6d-a00d-f88aec2a108e",
  "changes": { "study_year": 5, "father_phone": "+201112345678" } }
```

`changes` holds only the fields asked for: `name`, `birth_date` (`YYYY-MM-DD`), `gender`
(`male` or `female`), `study_year` (1-18), `phone`, `father_phone`, `mother_phone` (Egyptian
mobiles as `+201XXXXXXXXX`; `null` clears the father's or the mother's). Apply it as if the
class servant had edited the person. Your trigger then sends the person with
`PUT /v1/integration/people/{ref}` (a newer `updated_at`), which brings the change to the Core.
A person you no longer hold: answer `200` and ignore it.

#### `push.send`

A notification for a servant or the priest in the Church Admin app.

```json
{ "recipients": { "uids": ["k2Jd9sQx0aT1"] },
  "title": "طلبات ربط",
  "body": "فيه طلب ربط جديد في فصلك",
  "code": "coreLinkRequest",
  "params": { "cohort_id": "0193b1c2-80ca-7d35-8b9e-5ad84d826209" } }
```

How to send it:

- `recipients.uids` are Firebase uids (those your sync sent in `PUT /users/{uid}`). Send to
  their tokens in `users_fcm_tokens`. The design also allows `recipients.permission` (a
  permission name such as `follow_servants`: every user who holds it); the Core sends only
  `uids` today, but accept both.
- **Add `senderUID`** to the push data yourself (the fixed id that stands for the system): the
  app reads it as required.
- **Do not put a new value in the push's `type`**: the app converts `type` to an enum. The kind
  of alert travels in `code`. The app opens a screen by `code`; an unknown `code` opens the
  notifications list.
- Put `code` and `params` in the push data (FCM data values are strings). `title` and `body` are
  Arabic and never contain a makhdoum's name; the app shows names inside the screen.

Codes sent today:

| `code` | When | `params` | The app opens |
| --- | --- | --- | --- |
| `coreFollowUp` | Sunday 12:00 Cairo, to each servant with a cohort assignment that has `view` (not the priest's role), when some of the people he follows need encouragement or are past 30 days without communion or confession | `count` (people who need encouragement), `sacraments_count` (only when above 0) | Class follow-up |
| `coreLinkRequest` | A link request waits in a class. To the servants with `view` on the class or a service above it (not the priest); at most once an hour per class | `cohort_id` | Link requests of that cohort |
| `coreEditRequest` | A new edit request in a class. Same recipients and limit | `cohort_id` | Edit requests of that cohort |
| `coreLevelUp` | The servant's own notebook: a new level | `profile_id`, `inbox_item_id` | My notebook |
| `coreMedal` | The servant's own notebook: a medal | `profile_id`, `inbox_item_id` | My medals |
| `coreRuleChanged` | The servant's own rule was changed (by the priest) | `profile_id`, `inbox_item_id` | My rule |
| `coreNotification` | Any other notification of his own notebook (his reminders, a level set by hand, a new book …) | `profile_id`, `inbox_item_id` | The notifications list (`GET …/inbox`) |

`cohort_id` is the **Core's** cohort id: the app maps it to your cohort with `GET /v1/cohorts`
(`id` → `ref`). The servant turns his own notebook's notifications on or off with
`notification-prefs` ([A4](#a4-the-servants-own-notebook)). The texts are placeholders the
church owner may replace; they may change without a new `code`.

`level.up` and `medal.awarded` exist for other registered projects; Church Admin does not
receive them.

## B12. Checklist for the backend developer

Setup

- [ ] Secrets per environment: the Core's URL, the integration key, the `coreEvents` secret.
      None of them in the app or the repository.
- [ ] Give the Core team the `coreEvents` URL for each environment.

Triggers (Hasura event triggers, retries on), each calling a Cloud Function that sends the
full record with its own `updated_at`:

- [ ] Service, class or group added, changed or deleted → `PUT /v1/integration/cohorts/{ref}`.
- [ ] Person added, changed or deleted → `PUT /v1/integration/people/{ref}`.
- [ ] User approved, changed, set to pending or disabled → `PUT /v1/integration/users/{firebase uid}`
      (with `admin` for the dashboard's users).
- [ ] Person added to or removed from a class → `PUT /v1/integration/assignments/{ref}` with
      `kind: membership`.
- [ ] Servant assigned, his scope or permissions changed, or removed →
      `PUT /v1/integration/assignments/{ref}` with `kind: servant`, `scope` and `permissions`
      (`view`, `set_rule`, and the new `follow_servants` for service leaders).
- [ ] The priest's role given or taken → `PUT /v1/integration/assignments/{ref}` with
      `kind: priest`.
- [ ] Confession or communion recorded → `PUT /v1/integration/people/{ref}/sacraments`.
- [ ] Every deletion is sent as `deleted: true` with the deletion time as `updated_at`.
- [ ] Retries follow [B7](#b7-answers-and-retries): retry 429, 5xx and timeouts; never 401,
      404 or 422.

Once

- [ ] The first migration in the order of [B8](#b8-the-first-migration), then counts and a
      reconciliation with no difference, then a ping.

Every night

- [ ] The reconciliation of [B9](#b9-the-nightly-reconciliation) for the four kinds: resend
      `missing` and `stale`, look into `extra`, run again with `after_resend: true`.

The `coreEvents` function

- [ ] Verifies the signature and the timestamp on the raw body (401 otherwise).
- [ ] Applies each `id` once; answers 200 to a repeat and to an unknown `type`; answers within
      10 seconds.
- [ ] `sacrament.recorded` → the person's confession or communion history.
- [ ] `person.linked` / `person.unlinked` → the «مفعّل» mark, newest `occurred_at` wins.
- [ ] `person.update_requested` → change the person; the trigger syncs it back.
- [ ] `push.send` → FCM to the recipients' tokens in `users_fcm_tokens`, with `senderUID`,
      `code` and `params` in the data, `type` untouched.

## The dashboard (core-admin)

A separate web dashboard, `core-admin`, lets the church's admins switch features on or off (for
the church, a stage or a service) and change church settings. It signs in with Church Admin's
Firebase users (`client_app: core-admin`); the admin permission comes from `admin: true` in
the user sync ([B4](#b4-users)). Its routes (`/v1/admin/*`) are not part of Church Admin.
