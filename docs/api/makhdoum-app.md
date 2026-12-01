# Makhdoum app: API integration guide

For the Flutter developer of the makhdoum app (the app a person uses for their spiritual
notebook). With this page and the Postman collection you can build every screen of the app.
It covers only what the makhdoum app calls; Church Admin's calls are documented separately.

- **The contract** is `openapi.json` (Swagger UI at `{{base_url}}/docs`, not in production).
  Generate the Dart client from it: every operation has a stable `operationId`
  (`Days_mark`, `Profiles_list`, ...) and every body a named schema. Write by hand only what
  the contract does not hold: the offline queue, the session renewal, and a new `op_id` per write.
- **The examples** in `makhdoum-app.postman_collection.json` are recorded from the end-to-end
  tests, so they are what the server really returns (the success case and each refusal).
  Tokens in them are cut short.
- **The rule of the whole API:** the server decides, the app draws. The app never calculates
  a complete day, a streak, the tree, a level, a medal or a reminder. Every response carries
  what its screen needs.

All names, numbers and ids on this page are invented.

## Contents

1. [Environments](#1-environments)
2. [Sign-in and the session](#2-sign-in-and-the-session)
3. [Errors and conventions](#3-errors-and-conventions)
4. [Profiles](#4-profiles)
5. [Joining](#5-joining)
6. [The notebook](#6-the-notebook)
7. [Progress](#7-progress)
8. [Notifications](#8-notifications)
9. [Library, edit requests, points board, fasting reminders](#9-library-edit-requests-points-board-fasting-reminders)
10. [Screen-by-screen checklist](#10-screen-by-screen-checklist)

---

## 1. Environments

| | Local | Staging |
| --- | --- | --- |
| `base_url` | `http://localhost:3000` | `https://139-99-105-53.sslip.io` |
| Firebase project | Auth Emulator at `127.0.0.1:9099`, project `demo-makhdoum` | `makhdoum-staging` (Google and Apple sign-in, FCM) |
| Swagger UI | `http://localhost:3000/docs` | `https://139-99-105-53.sslip.io/docs` |
| Test profiles (`POST /v1/dev/profiles`) | Yes | Yes (the route does not exist in production) |

**Headers:**

| Header | Value |
| --- | --- |
| `Authorization` | `Bearer <access_token>` on every route except `/health`, `/v1/auth/exchange` and `/v1/auth/refresh` |
| `Content-Type` | `application/json` on every request with a body (the photo upload sends the image type instead) |
| `X-App-Version` | The app's version as `MAJOR.MINOR.PATCH`, for example `1.4.0`. `GET /v1/profiles` uses it to leave out features this version cannot show; another format is ignored. Sending it on every call is harmless |

**The client app key** is always `"client_app": "makhdoum-app"`. A token from another Firebase
project is refused.

**Health** (no token): `GET /health` answers `{"status":"ok","version":"0.1.0","database":"up"}`,
or 503 when the database is down.

### Test profiles (local and staging)

To build screens before the joining flow works for you, create a profile linked to your own
account, already on its stage:

```http
POST /v1/dev/profiles
```
```json
{ "op_id": "41ac7d58-fe9a-4ca1-8532-63048d0a3269", "display_name": "مينا عادل",
  "stage": "primary", "role": "guardian", "birth_date": "2015-03-14", "gender": "male" }
```
```json
{ "id": "41ac7d58-fe9a-4ca1-8532-63048d0a3269", "display_name": "مينا عادل", "stage": "primary",
  "role": "guardian", "program_id": "01937000-0000-7000-8000-000000001001",
  "features": ["leaderboard", "library", "notebook"], "pin_protected": false }
```

`stage` is `primary`, `prep`, `secondary`, `university` or `servant`; `role` is `self` or
`guardian`; `birth_date` and `gender` are optional. The same `op_id` again returns the same
profile (201). Never call this route from release builds.

### Postman

1. Import `makhdoum-app.postman_collection.json` and `staging.postman_environment.json` (or
   `local.postman_environment.json`).
2. Staging: put the staging address in `base_url`. Sign in on a debug build and paste the
   Firebase ID token (`await FirebaseAuth.instance.currentUser!.getIdToken()`) into `id_token`.
   Local: run "Sign in on the Firebase Auth Emulator" instead.
3. Run "Exchange a Firebase ID token for a Core session". It stores `access_token` and
   `refresh_token`; "List my profiles" stores `profile_id` and `program_id`; `today` and
   `week_start` are set to the Cairo date before every request.

---

## 2. Sign-in and the session

### 2.1 Exchange

1. Sign in with Firebase (Google or Apple) on the `makhdoum-staging` project. Take the
   Firebase **ID token**.
2. Exchange it once for a Core session. The first sign-in creates the account.

```http
POST /v1/auth/exchange
```
```json
{ "id_token": "eyJhbGciOiJSUzI1NiIs…", "client_app": "makhdoum-app" }
```
```json
{ "access_token": "eyJhbGciOiJI…", "refresh_token": "3BDN76-oKG-x…", "token_type": "Bearer",
  "expires_in": 900, "account_id": "01a22d0e-7a69-77cf-99bf-41bb41bec764" }
```

- Keep both tokens in secure storage (Keychain / Keystore). The access token lives 15 minutes
  (`expires_in` seconds).
- Keep `account_id`: you need it to leave a profile (section 5.7).
- Refusals: **401 `unauthenticated`** (the Firebase token is not valid for this app),
  **422 `validation_failed`** on `client_app`, **429 `rate_limited`** (30 exchanges a minute per
  address, 10 per Firebase user).
- After the exchange: register the device for push (section 8.1), then load the profiles
  (section 4.1).

### 2.2 Refresh: rotation and reuse

```http
POST /v1/auth/refresh
```
```json
{ "refresh_token": "3BDN76-oKG-x…" }
```

The answer has the same shape as the exchange: a **new** access token and a **new** refresh
token. Store both.

- A refresh token works **once**. Sending a used one again revokes the whole session
  (**401 `unauthenticated`**, "The refresh token is not valid"): the user must sign in again.
  So refresh from one place only, never two refreshes in parallel with the same token.
- A refresh token expires after 30 days. Each refresh gives a new one, so an app that is used
  keeps its session.
- 60 refreshes a minute per address (429 after that).

### 2.3 Handling 401

| Answer | Meaning | What the app does |
| --- | --- | --- |
| 401 `token_expired` | The access token is older than 15 minutes | Refresh, store both tokens, retry the call **once** |
| 401 `unauthenticated` on a normal call | No or bad token | Try one refresh; if it fails, sign in again |
| 401 `unauthenticated` on `/v1/auth/refresh` | The session is over (signed out, reused token, expired, account removed) | Clear the tokens, go to sign-in (Firebase `getIdToken()`, then exchange again) |

Put the refresh behind a single lock: when several calls get `token_expired` at once, one
refresh runs and the others wait for it, then retry with the new access token.

### 2.4 Sign out («تسجيل الخروج»)

```http
POST /v1/auth/sign-out
```
```json
{ "op_id": "54c7ea07-8999-44de-9bfb-505fd37bcdc4", "device_id": "01a22d0e-846f-72a4-8b50-268393811e07" }
```

**204**, no body. The session ends on the server: its refresh token stops working (the access
token lapses within 15 minutes). With `device_id` (the id from `POST /v1/devices`), this
install stops receiving pushes too. Signing out again is 204 and changes nothing. There is no
"sign out of all devices".

Then sign out of Firebase and clear the stored tokens, the mark queue and the cached data.

### 2.5 Delete the account («احذف حسابي»)

The user types the word `DELETE`; send it as typed.

```http
DELETE /v1/account
```
```json
{ "op_id": "1315acad-1bc8-405b-a53b-71b22f835f0b", "confirm": "DELETE" }
```
```json
{ "profiles_deleted": 1, "profiles_emptied": 0, "profiles_left": 0 }
```

It is final. The account goes with its sessions, devices and requests. For each profile it
opens:

| Count | What happened to the profile |
| --- | --- |
| `profiles_deleted` | Written in the app (section 5.1): deleted with all its data |
| `profiles_emptied` | A person the church already held, opened only by this account: its data is deleted, the person stays in the church, empty |
| `profiles_left` | Another account still opens it: only this account's link went |

Another word in `confirm` is **422** on `confirm`. Sending it again changes nothing.

**Then delete the Firebase user** (`FirebaseAuth.instance.currentUser!.delete()`). If Firebase
answers `requires-recent-login`, re-authenticate with Firebase only (do not call the exchange
again: that would create a new account) and delete again. The App Store requires this deletion
inside the app: put it in settings with a clear warning.

---

## 3. Errors and conventions

### 3.1 The error shape

Every error has one shape. Switch on `error.code`, never on `message` (English, for logs).

```json
{ "error": { "code": "validation_failed", "message": "A field is invalid",
             "details": { "fields": [{ "field": "value", "problems": ["value must not be less than 0"] }] } },
  "request_id": "req_01M8PGWYWDWXKH2QW3HQETP6T3" }
```

`request_id` here is the trace id of the call (also in the `x-request-id` response header):
quote it in bug reports. Do not confuse it with the `request_id` field of a join answer, which
is the id of the join request.

### 3.2 Codes the app must handle

| Status | Code | When | What the app does |
| --- | --- | --- | --- |
| 400 | `bad_request` | Malformed request (bad JSON) | A bug in the app: log it with `request_id` |
| 401 | `unauthenticated` | No or invalid token, invalid refresh token | Section 2.3 |
| 401 | `token_expired` | Access token expired | Refresh, retry once |
| 403 | `forbidden` | The account may not open this profile; a route this app may not call; a wrong PIN on unlock (with `details.tries_before_lock`); leaving with someone else's `account_id` | Reload `GET /v1/profiles` and leave the screen (on the PIN screen: "wrong PIN") |
| 403 | `feature_disabled` | The feature of this route is off for the profile | Hide that tab and reload the profile list |
| 403 | `profile_locked` | The profile has a PIN and this session has not unlocked it | Show the PIN screen, unlock, retry (section 4.7) |
| 404 | `not_found` | Unknown or removed resource (also a profile id that is not a UUID) | Reload the list it came from |
| 409 | `conflict` | The state does not allow it: a day no longer editable, the last link of a profile, an edit request already waiting or already decided | Reload; drop a queued mark (section 6.8) |
| 422 | `validation_failed` | A field is wrong; `details.fields` names each one | Show the problem next to each field |
| 429 | `rate_limited` | Too many attempts | Wait `details.retry_after_seconds` |
| 500 | `internal_error` | A server fault | "Something went wrong, try again"; keep queued marks |

`user_not_provisioned` and `person_not_synced` exist in the API but belong to Church Admin; the
makhdoum app never receives them. Treat any code you do not know like its status.

**`details.fields`**: `field` is the path of the wrong value: `name`, `birth_date`,
`items.0.time` (the first item of a list), `changes.study_year` (inside an object), `body` (the
photo). **Unknown fields are refused**: a body with a field the route does not take is 422.
Send exactly the fields documented.

### 3.3 `op_id` on every write

Every write carries an `op_id`: a UUID v4 the app makes. **Make it once per user action and keep
it** until the server has answered: a retry (timeout, offline, app killed) sends the **same**
`op_id`. A missing or non-UUID `op_id` is 422 on `op_id`.

| Writes | Where | A repeat with the same `op_id` |
| --- | --- | --- |
| Marks, sacraments, join, sibling accept, claim, book reading, edit request, test profile | Body | The server kept the `op_id`: it answers the first result and changes nothing |
| PIN, facts, notification preferences, item reminders, inbox read, withdraw an edit request, device, sign-out, account deletion | Body | Sets the same value again: same effect |
| Photo upload | **Query**: `PUT …/photo?op_id=…` (the body is the image) | Same effect |
| Delete a profile's data | Body | Already done: the profile is gone, so it answers 403. Treat as done |
| Exchange, refresh, unlock, `DELETE /v1/devices/{id}`, leaving a profile, `DELETE …/photo` | — | No `op_id` |

### 3.4 Days, times and ids

- **A day** is `YYYY-MM-DD` in **Africa/Cairo**. Compute "today" with a time-zone database (the
  `timezone` package), not a fixed offset: Egypt has summer time. Send the day explicitly with
  every call, so a mark made at 23:59 never lands on the next day.
- **A timestamp** is ISO 8601 in UTC (`2026-11-30T15:24:14.057Z`). Show it in local time.
- **A time of day** (reminders) is `HH:00` in Cairo, on the hour.
- **Ids** are opaque strings. Do not parse them.

### 3.5 The active profile and lists

- Every profile call names the profile in the path: `/v1/profiles/{profile_id}/...`. The server
  checks on every call that the account may open it (403 `forbidden` otherwise).
- Lists answer `{ "items": [...] }`, some with `"next_cursor": null`. Only the inbox pages
  (section 8.3).

### 3.6 When the API changes

Nothing inside `/v1` is removed or changes type; fields and endpoints are only added. Read
unknown fields as optional and ignore them. Expect new values in open lists (feature keys,
notification kinds, medal keys, item keys) and skip the ones you do not know.

---

## 4. Profiles

The **account** signs in; the **profile** owns the notebook. One account can open several
profiles (a mother and her two children on one phone), and one profile can be opened from
several accounts (the father's phone and the child's own).

### 4.1 The profile picker

```http
GET /v1/profiles
X-App-Version: 1.4.0
```
```json
{ "items": [
    { "id": "01a22d0e-8226-7700-8bff-0e915de204b1", "display_name": "كاترين فادي لطيف",
      "stage": "prep", "role": "self", "program_id": "01937000-0000-7000-8000-000000001002",
      "features": ["leaderboard", "library", "notebook"], "pin_protected": false },
    { "id": "01a22d0e-80d5-707b-b17a-51dfd6a112ae", "display_name": "مينا عادل فهيم",
      "stage": "primary", "role": "guardian", "program_id": "01937000-0000-7000-8000-000000001001",
      "features": ["leaderboard", "library", "notebook"], "pin_protected": true } ],
  "next_cursor": null }
```

| Field | Use |
| --- | --- |
| `display_name` | The name on the profile card |
| `stage` | Decides the skin: `primary`, `prep`, `secondary`, `university`, `servant`. May be null (no program yet) |
| `role` | `self` (the person's own profile) or `guardian` (a parent opens a child's) |
| `program_id` | Load the program with it (section 4.3). May be null |
| `features` | Which tabs to show (section 4.2) |
| `pin_protected` | Show a lock on the card (section 4.7) |

- No profile: start the joining flow (section 5), after checking
  `GET /v1/profiles/join-requests` for a request that is still waiting.
- One profile: open it directly. Several: show the picker and remember the choice.
- Switching profile reloads everything. Reload this list after any join, claim, unlink, data
  deletion, and on a `forbidden` or `feature_disabled` answer. A profile can move to another
  stage (the school year moves up at the Nayrouz): `stage` and `program_id` then change.

### 4.2 Features: which tabs to show

| Key | Tab | Routes it guards |
| --- | --- | --- |
| `notebook` | The notebook, home, rule, medals, sacraments | `…/days*`, `…/rule`, `…/progress`, `…/medals`, `…/sacraments` |
| `library` | «المكتبة» | `…/library*` |
| `leaderboard` | «النقط والترتيب» | `…/leaderboard` (never on a `servant` profile) |

- A feature that is off answers its routes with **403 `feature_disabled`**: hide the tab.
- Ignore keys you do not know (`competitions` exists but has no screen yet).
- The inbox, notification settings, account screen, facts and photo, PIN, followers and edit
  requests are not behind a feature.
- Send `X-App-Version`: a feature that needs a newer app than yours is left out of `features`.

### 4.3 The program

```http
GET /v1/programs/{program_id}
If-None-Match: <the ETag you stored>
```

The current version of the profile's program. Cache it with its `ETag`; **304** means your copy
is current. It holds (abridged):

```json
{ "id": "01937000-0000-7000-8000-000000001001", "stage": "primary", "skin": "skin_primary",
  "version": 5, "version_id": "01a229f1-c95f-70f0-8f84-32e00da848bb",
  "items": [
    { "key": "prayer_prime", "core": true, "type": "check", "target": 1, "reminder_time": "06:00" },
    { "key": "bible", "core": true, "type": "count", "target": 2, "reminder_time": "21:00" },
    { "key": "jesus_prayer", "core": false, "type": "count", "target": 50, "reminder_time": null },
    { "key": "metanoia", "core": false, "type": "count", "target": 12, "reminder_time": null, "calendar": "metanoias" },
    { "key": "fasting", "core": false, "type": "check", "target": 1, "reminder_time": null, "calendar": "fasts" } ],
  "levels": { "count": 8, "names": ["المستوى الأول", "المستوى الثاني", "…"], "days_per_part": 120, "parts_per_level": 3 },
  "tree": { "stages": [ { "stage": 1, "name": "seed", "part": 1, "parts": 2, "from_complete_days": 1, "endures_days": 7 } ],
            "thirst_levels": 15, "fruit_after_streak": 0, "branch_every_complete_days": 0,
            "thirsty_after_missed_days": 1, "dies_after_missed_days": 8 },
  "streak": { "milestones": { "first": [5, 15, 25], "every": 10 },
              "counted_items": ["prayer_prime", "prayer_compline", "bible"] } }
```

- Item **labels, icons and art live in the app**, looked up by `key`. Today's programs hold
  eleven items: `prayer_prime`, `prayer_terce`, `prayer_sext`, `prayer_none`,
  `prayer_vespers`, `prayer_compline`, `prayer_midnight`, `bible`, `jesus_prayer`, `metanoia`,
  `fasting`. Read them from the program; do not hard-code the list.
- `type`: `check` (done or not, target 1) or `count` (a number up to `target`).
- `core: true` items decide whether a day is complete (section 6.5).
- `calendar`: the church's calendar decides on which days the item appears (section 6.6).
- `reminder_time`: the stage's default push time of the item (section 8.5).
- `levels.names` are the Arabic level names to show. `tree.stages` lists the 30 stages
  (section 7.3).
- Draw the screens from the **day** and **progress** responses, not from the program: the
  program is for labels, the rule screen's legend and the tree's map of stages.

### 4.4 The account screen («بياناتي»)

```http
GET /v1/profiles/{profile_id}/about
```
```json
{ "display_name": "كاترين فادي لطيف", "gender": "female", "study_year": 8, "next_study_year": 9,
  "moves_up_on": "2027-09-12", "church": "كنيسة مار جرجس",
  "classes": [{ "id": "01a22d0e-80ca-7d35-8b9e-5ad84d826209", "name": "فصل تانية إعدادي" }],
  "servants": ["مريم سامح جرجس"],
  "deacon": null, "married": null, "marriage_date": null,
  "photo_url": "/v1/profiles/01a22d0e-8226-7700-8bff-0e915de204b1/photo",
  "photo_updated_at": "2026-11-30T15:24:15.866Z" }
```

| Field | Use |
| --- | --- |
| `gender` | `male` / `female`: the app's wording (كمّلت / كمّلتي) |
| `study_year` | 1-18: 1-6 primary, 7-9 prep, 10-12 secondary, 13-18 university |
| `next_study_year`, `moves_up_on` | «هتطلع تالتة إعدادي في عيد النيروز» (`moves_up_on` is the next Nayrouz) |
| `church`, `classes` | The church and the classes the profile belongs to |
| `servants` | «خادمك»: names of the servants who follow this person (only those whose assignment covers them: a boys' or girls' servant of the class) |
| `deacon`, `married`, `marriage_date` | Set by the person (section 4.5) |
| `photo_url`, `photo_updated_at` | A path relative to `base_url`; null without a photo |

Any field may be null and any list empty (a profile without a class yet): show what is there.
The name, birth date, gender, study year and numbers come from the church's records and are
read-only here: the "request a change" button opens an edit request (section 9.2).

### 4.5 What the person sets: deacon, married, photo

**Facts**

```http
PUT /v1/profiles/{profile_id}/facts
```
```json
{ "op_id": "98186d30-fef8-450c-a93b-6597e6219934", "married": true, "marriage_date": "2024-06-01" }
```
```json
{ "deacon": null, "married": true, "marriage_date": "2024-06-01", "photo_updated_at": null }
```

- Each of `deacon`, `married`, `marriage_date` is optional: **absent keeps** the value, **null
  clears** it.
- `marriage_date` is a past day and needs `married: true` (422 on `marriage_date`). Setting
  `married` to false or null clears the date.
- `GET /v1/profiles/{profile_id}/facts` reads the same four fields (no `photo_url`; that is in
  `…/about`).

**Photo**

```http
PUT /v1/profiles/{profile_id}/photo?op_id=d8b5d86f-a7ad-4af4-9fe1-a054df04af24
Content-Type: image/jpeg

<the image bytes>
```
```json
{ "content_type": "image/jpeg", "size": 48213, "photo_updated_at": "2026-11-30T15:24:15.866Z" }
```

- The body is the **raw image**, not JSON and not multipart.
- `Content-Type`: `image/jpeg`, `image/png` or `image/webp`. The bytes must really be that
  type.
- At most **300 KB** (307,200 bytes). Crop and shrink it in the app first (for example
  512 x 512, JPEG quality 80).
- 422 on `body` for another type, bytes that are not that type, or a larger file; 422 on
  `op_id` without a UUID in the query.
- `GET /v1/profiles/{profile_id}/photo` returns the image with its `Content-Type`; it needs the
  `Authorization` header (pass it to your image loader). 404 without a photo. Cache it and
  fetch it again when `photo_updated_at` changes.
- `DELETE /v1/profiles/{profile_id}/photo`: 204.
- Only the profile's own accounts see the photo; servants do not.

### 4.6 Who follows me

```http
GET /v1/profiles/{profile_id}/followers
```
```json
{ "items": [ { "name": "بيشوي سمير حنا", "role": "servant", "permissions": ["set_rule", "view"],
               "last_viewed_at": "2026-11-30T15:24:15.385Z" } ],
  "next_cursor": null }
```

Everyone who may see this profile's progress: `role` is `priest`, `service_leader` or
`servant`; `permissions` holds `view` and possibly `set_rule` (may change the rule);
`last_viewed_at` is when they last looked (null: never). Followers see progress only, never
anything the person writes.

### 4.7 PIN

An optional PIN per profile, for a teenager who wants privacy on a shared phone. It locks the
profile for **every other session**, guardians included.

**Set or remove** (the profile must be open in this session):

```http
PUT /v1/profiles/{profile_id}/pin
```
```json
{ "op_id": "bdbb666b-4fa9-437a-b86a-073735f41530", "pin": "2468" }
```
```json
{ "pin_protected": true }
```

`pin` is 4 to 6 digits, or `null` to remove it (`{ "pin_protected": false }`). The session that
sets it stays in.

**When a call answers 403 `profile_locked`**, show the PIN screen:

```http
POST /v1/profiles/{profile_id}/unlock
```
```json
{ "pin": "2468" }
```
```json
{ "unlocked_until": "2026-11-30T15:54:14.530Z" }
```

- The unlock lasts **30 minutes** for this session. After that, calls answer `profile_locked`
  again: show the PIN screen and retry.
- Wrong PIN: **403 `forbidden`** with `details.tries_before_lock` (2, then 1).
- After 3 wrong PINs: **429 `rate_limited`** with `details.retry_after_seconds`. The wait starts
  at one minute and doubles with each further wrong PIN (up to a day). Show a countdown.
- A profile without a PIN answers `{ "unlocked_until": null }`.
- Three calls work on a locked profile without unlocking: unlock, leaving the profile
  (section 5.7) and deleting its data (section 4.9).

### 4.8 Devices and the push token

See section 8.1: `POST /v1/devices` after every sign-in and whenever FCM gives a new token.

### 4.9 Delete a profile's data

In the profile's settings («امسح بياناتي»). Show what will go, then ask the user to type the
profile's **first name**.

```http
DELETE /v1/profiles/{profile_id}/data
```
```json
{ "op_id": "3702c4d4-45fa-494c-8ea6-ffbf4f0b86d0", "confirm": "مينا" }
```
```json
{ "removed": { "days": 40, "marks": 112, "sacraments": 2, "rule_versions": 1, "progress": 1,
               "medals": 3, "inbox": 9, "notification_prefs": 1, "daily_summaries": 40,
               "library_readings": 1, "links": 2, "edit_requests": 1, "photos": 1 } }
```

Final, for every account: days, marks, rule versions, progress, medals, sacrament dates, inbox,
preferences, readings, edit requests, the photo, and **every account's link** (the profile
leaves every picker). A person the church holds stays in its records, empty. Another first name
is 422 on `confirm`. Then reload `GET /v1/profiles`.

---

## 5. Joining

How a signed-in account gets its first profile. **The first release focuses on people who join
alone** from their class link (most are secondary or older). The guardian flows (a parent
linking a child) work too and are described after.

### 5.0 The class link

The class servant shares a **class link or QR code** from Church Admin. It carries a signed
**invite token**, valid for 30 days. When the app is opened from that link (deep link or QR
scan), take the token and keep it for the join form; send it as `invite`. The token ties the
join to that class. An altered or expired token is **422** on `invite`: "ask your servant for a
new link". The exact link format is agreed with the Church Admin team; the Core only checks the
token.

### 5.1 A profile the person writes (the join form)

The main path. The person fills the form opened from the class link. **It opens at once**: the
class link is the servant's approval.

```http
POST /v1/profiles/join
```
```json
{ "op_id": "87115371-3c67-40b8-9cdb-494b021622cf",
  "invite": "eyJ0IjoiMDE5MzcwMDAtMDAwMC03MDAw…",
  "name": "كاترين فادي لطيف",
  "birth_date": "2013-03-03",
  "gender": "female",
  "study_year": 8,
  "phone": "01223456789",
  "mother_phone": "01009876543" }
```
```json
{ "outcome": "linked", "profile_id": "01a22d0e-8226-7700-8bff-0e915de204b1",
  "request_id": "01a22d0e-8225-77d2-9e60-681f9e3ada35", "choices": null }
```

| Field | Required | Rule (422 on the field otherwise) |
| --- | --- | --- |
| `op_id` | Yes | UUID |
| `invite` | Yes | The class link's token |
| `name` | Yes | The full name, **two to six words, Arabic letters only**, at most 120 characters |
| `birth_date` | Yes | `YYYY-MM-DD`, a day that has passed (Cairo), from 1900-01-01 |
| `gender` | Yes | `male` or `female` |
| `study_year` | Yes | 1-18: 1-6 primary, 7-9 prep, 10-12 secondary, 13-18 university |
| `phone` | Yes | The person's own mobile: an Egyptian mobile (010, 011, 012 or 015 and 8 digits; `+20`, `0020` and Arabic digits are accepted) |
| `father_phone`, `mother_phone` | No | Egyptian mobiles; empty or absent means none |
| `role` | No | `self` by default for this form (section 5.2) |

- `gender` and `study_year` go together: one without the other is 422. They are what makes
  the join a written profile; without them the join is the matching flow (section 5.3).
- The answer is `outcome: "linked"` with `profile_id`: reload `GET /v1/profiles` and open it.
- Behind the scenes the Core looks for the person in that class. When it finds them safely
  (one strong match, a profile nobody opens yet and with no data), the profile continues that
  person with their history; otherwise it is a new profile on the school year's stage. Either
  way the person is in the class at once.

Example refusal, a name of one word:

```json
{ "error": { "code": "validation_failed", "message": "The written profile is not valid",
             "details": { "fields": [{ "field": "name", "problems": ["name must be two to six words in Arabic letters"] }] } },
  "request_id": "req_01M8PGX0GB1MKJ5G3AW4VMA8NC" }
```

### 5.2 Role: self or guardian, and the minimum study year

- `role: "self"`: the person's own account and phone. Allowed only from the church's minimum
  study year (default 6, sixth primary). Below it the join is **422 on `role`** ("role self
  needs study year 6 or above"): tell the user a parent links them.
- `role: "guardian"`: a parent fills the form for a child.
- Default: `self` for a written profile (section 5.1), `guardian` for a matching join
  (section 5.3). A person joining alone without a class link must send `role: "self"`.

### 5.3 Joining by matching (no form, or a parent linking a child)

Name, birth date and one phone (the person's, the father's or the mother's). The Core matches
them against the church's records. With `invite`, the search stays inside that class and the
match is stronger. Without `invite`, it searches the whole church.

```http
POST /v1/profiles/join
```
```json
{ "op_id": "d5b309ae-7db2-4921-bd12-bf48dad0c399", "name": "مينا عادل فهيم",
  "birth_date": "2015-03-14", "phone": "01012345678" }
```
```json
{ "outcome": "linked", "profile_id": "01a22d0e-80d5-707b-b17a-51dfd6a112ae",
  "request_id": "01a22d0e-817b-7224-821f-61526914a6d8", "choices": null }
```

`name` is in Arabic letters (three or four names work best). The phone is an Egyptian mobile
and the birth date a past day, as in 5.1. Switch on `outcome`:

| `outcome` | Other fields | Show |
| --- | --- | --- |
| `linked` | `profile_id`, `request_id` | Open the profile now. The class servant confirms later; if he rejects, the profile leaves the picker and the marks made meanwhile are deleted |
| `pending` | `request_id` | «طلبك وصل لخادمك»: waiting for the servant. It appears in `GET /v1/profiles` once he approves (a `link` push arrives) |
| `not_found` | — | «ملقيناكش، كلم خادمك» |
| `which_one` | `choices` | Twins. Show the first names in `choices` and send the join again with `choice` (one of them) and a **new** `op_id` |

```json
{ "outcome": "which_one", "profile_id": null, "request_id": null, "choices": ["مارقس", "مارك"] }
```

The answer never shows a name or anything that was not typed, except the twins' first names.

### 5.4 The account's requests

```http
GET /v1/profiles/join-requests
```
```json
{ "items": [ { "id": "01a22d0e-8225-77d2-9e60-681f9e3ada35", "state": "approved", "source": "written",
               "profile_id": "01a22d0e-8226-7700-8bff-0e915de204b1", "name": "كاترين فادي لطيف",
               "created_at": "2026-11-30T15:24:15.269Z", "decided_at": "2026-11-30T15:24:15.262Z" } ],
  "next_cursor": null }
```

The account's last 20 requests, newest first. `name` is what was typed.

| `state` | Meaning |
| --- | --- |
| `pending` | Waiting for the servant |
| `provisional` | Linked at once, the servant has not confirmed yet: `profile_id` is open |
| `approved` | Open `profile_id` (also in `GET /v1/profiles`) |
| `rejected` | «كلم خادمك» |

`source` is `join`, `sibling` or `written`. Use this list for the "waiting for your servant"
screen when the account has no profile yet.

### 5.5 Sibling suggestions («ده كمان ابنك؟»)

After a link, a guardian may be offered unlinked brothers and sisters from the same family:

```http
GET /v1/profiles/suggestions
```
```json
{ "items": [ { "id": "01a22d0e-80e5-7081-a831-92b343b24046", "first_name": "مريم",
               "sibling_of": "01a22d0e-80d5-707b-b17a-51dfd6a112ae" } ],
  "next_cursor": null }
```

First names only. Accept one with `POST /v1/profiles/suggestions/{id}/accept` and
`{ "op_id": "…" }`: the answer has the join's shape (`linked` at once when the sibling has no
data yet, otherwise `pending`).

### 5.6 "I have a code" (a servant's own notebook)

A servant who is also a parent uses the makhdoum app with his own account. To open his
**servant** notebook here too, Church Admin shows him a short code (10 minutes, single use).
He types it in the app:

```http
POST /v1/profiles/claim
```
```json
{ "op_id": "910815d1-1fe5-4eea-9511-611371468b8a", "code": "YN6F-CUHC" }
```
```json
{ "profile_id": "01a22d0e-8115-7f23-9dfa-74b3bcd19f0b", "role": "self" }
```

The dash and the case do not matter. A wrong, used or expired code is **422** on `code`; five
tries an hour per account and 20 per address (429 after that). The servant profile then appears in the picker
with `stage: "servant"` (it has no points board).

### 5.7 Leaving a profile

A guardian removes **his own** link (the profile leaves his picker; its data stays):

```http
DELETE /v1/profiles/{profile_id}/links/{account_id}
```

`account_id` is your own, from the exchange. **204**. Someone else's `account_id` is 403; the
last link of a profile is **409** (use "delete the data" instead, section 4.9).

### 5.8 Limits

Five join attempts per account per day and 20 per network address per day (429 with
`details.retry_after_seconds`). Repeating an `op_id` does not count against the account's five.

---

## 6. The notebook

All notebook routes need the `notebook` feature.

### 6.1 Read a day

```http
GET /v1/profiles/{profile_id}/days/{day}
```

Draw the day screen **only** from this response. A day with no marks returns every item at 0.

```json
{ "day": "2026-11-30", "editable": true,
  "items": [
    { "key": "prayer_prime", "type": "check", "target": 1, "value": 1, "core": true },
    { "key": "prayer_terce", "type": "check", "target": 1, "value": 0, "core": false },
    { "key": "prayer_sext", "type": "check", "target": 1, "value": 0, "core": false },
    { "key": "prayer_none", "type": "check", "target": 1, "value": 0, "core": false },
    { "key": "prayer_vespers", "type": "check", "target": 1, "value": 0, "core": false },
    { "key": "prayer_compline", "type": "check", "target": 1, "value": 1, "core": true },
    { "key": "prayer_midnight", "type": "check", "target": 1, "value": 0, "core": false },
    { "key": "bible", "type": "count", "target": 2, "value": 2, "core": true },
    { "key": "jesus_prayer", "type": "count", "target": 50, "value": 0, "core": false },
    { "key": "metanoia", "type": "count", "target": 12, "value": 0, "core": false },
    { "key": "fasting", "type": "check", "target": 1, "value": 0, "core": false } ],
  "complete": true,
  "progress": { "streak": 1, "longest_streak": 1, "level": 1, "part": 1, "complete_days": 1,
                "days_needed": 120, "streak_milestone": null,
                "tree": { "stage": 1, "shape": "seed", "shape_part": 1, "shape_parts": 2, "endures_days": 7,
                          "days_on_tree": 0, "next_stage_from": 2,
                          "thirst": { "level": 1, "state": "watered", "hours": 0, "since": null, "dies_at": null },
                          "thirsty": false, "fruits": 0, "branches": 0, "dead": false, "planted_on": "2026-11-30" } } }
```

| Field | Meaning |
| --- | --- |
| `items` | The items of that day's rule, in order, with `value` (0 when unmarked). Draw exactly these |
| `editable` | Whether marks are accepted for this day (section 6.4). False: read-only |
| `complete` | The day is complete: the tree drank (section 6.5) |
| `progress` | The profile's progress now (section 7.1), the same block as `GET …/progress` |

A past day keeps the rule that applied then. A **future day is 422** on `day`; a day that is not
`YYYY-MM-DD` is 422 too.

### 6.2 Mark an item

```http
POST /v1/profiles/{profile_id}/days/{day}/marks
```
```json
{ "op_id": "e8e015b6-60ea-4a45-bc0d-4e8c0ff1b7a8", "item": "bible", "value": 2 }
```

The answer is the **updated day**, same shape as 6.1: no second read.

- `value` is the **new value for the day**, not an increment. A `check` item: 1 done, 0 undone.
  A `count` item: the total so far (12 metanoias = `12`). 0 takes a mark back.
- A value **above the target is capped** at the target (`jesus_prayer: 500` stores 50).
- `value` is 0 to 10,000; negative is 422 on `value`.
- An item that is not in that day (a key the rule does not hold, or metanoias on a Sunday) is
  **422 on `item`**.
- A day that is no longer editable is **409 `conflict`**.
- When `progress.streak_milestone` is set (5, 15, 25, 35…), this mark made the streak reach a
  milestone: celebrate now. It is null on every other answer.
- Medals are **not** in this answer: they arrive seconds later (section 7.5).

Make a new `op_id` for each tap (or for the final value after a counter settles, if you
debounce), and keep it with the mark until the server answers.

### 6.3 Items and their types

| Type | Widget | Send |
| --- | --- | --- |
| `check` | A checkbox | `1` done, `0` undone |
| `count` | A counter up to `target` | The day's total |

`core: true` marks the items that decide the day (show them first or highlight them).

### 6.4 Editable days, late marks and the grace window

- **Today** is always editable.
- **Yesterday** stays editable for 24 hours after it ends (all of today, Cairo). A late mark on
  yesterday is accepted and the server recalculates the progress with it.
- Older days are read-only: `editable: false`, and a mark is 409.

Use `editable` from the day response; never decide it on the phone.

### 6.5 The complete day

A day is **complete** when every `core` item of that day's rule reached its target (in today's
programs: `prayer_prime`, `prayer_compline`, and `bible` at 2). Other items do not change it;
they still earn points (section 9.3). The server decides it and sends `complete`: never
calculate it.

### 6.6 The church calendar

The church's calendar is the server's (E3traf's Coptic calendar). Whatever the rule says:

- **Metanoias** (`metanoia`, `calendar: "metanoias"`) are not asked on a **Saturday or Sunday**.
- **Fasting** (`fasting`, `calendar: "fasts"`) appears only on a day the church fasts (never a
  Saturday or Sunday, except Holy Saturday).

The day response already leaves them out on other days: draw the items as they come. A mark on
a left-out item is 422.

### 6.7 The rule screen and the upcoming rule

```http
GET /v1/profiles/{profile_id}/rule
```

Abridged (`"…"` stands for the other items and weekdays):

```json
{ "source": "personal",
  "set_by": { "kind": "account", "account_id": "01a22d0e-7a85-797f-b40e-b7f8ec5864dc" },
  "effective_date": "2026-11-30",
  "weekdays": [
    { "weekday": 0, "items": [ { "key": "prayer_prime", "type": "check", "target": 1, "core": true },
                               { "key": "bible", "type": "count", "target": 3, "core": true } ] },
    { "weekday": 1, "items": [ "…" ] } ],
  "upcoming": { "source": "personal",
                "set_by": { "kind": "account", "account_id": "01a22d0e-7a85-797f-b40e-b7f8ec5864dc" },
                "effective_date": "2026-12-07",
                "weekdays": [ "…" ] } }
```

- `weekdays`: seven entries, `0` = Sunday … `6` = Saturday, each with its items and targets.
- `source`: `program` (the stage's default rule; `set_by.kind: "program"`, `effective_date`
  null) or `personal` (set for this person by a servant or the priest from Church Admin;
  `set_by.kind: "account"`, in force since `effective_date`). The response does not carry the
  name of who set it: say «القانون ده حدده خادمك» rather than a name.
- `upcoming`: the next rule already set to start after today, or null. Show «قانون جديد من
  ٧ ديسمبر» with its weekdays.
- The rule screen shows the rule **as set**: metanoias and fasting can appear on every weekday
  here; the day response applies the calendar (section 6.6).
- The person cannot edit the rule. When a servant changes it, a `rule_changed` notification
  arrives with `data.effective_date`.
- The day response already follows the rule of that day; use this screen only to show it.

### 6.8 Offline marks

1. On each tap, update the screen optimistically and put `{op_id, profile_id, day, item, value}`
   in a persistent queue (the `op_id` is made once, here).
2. When the connection returns, send the queue **in order**, each with its **original**
   `op_id`, and replace the day on screen with the server's answer.
3. A mark the server already has answers 200 with its first result; nothing is applied twice.
4. **409** (the day closed while offline): drop that mark and reload the day. **422**: drop it
   and log it. **401**: refresh and continue. **500** or no network: keep the queue and retry
   later.

The day in each mark is the day the user saw, so a queue sent after midnight still lands on the
right day (yesterday stays editable all of today).

### 6.9 The week strip and the day map

```http
GET /v1/profiles/{profile_id}/days?from=2026-11-24&to=2026-11-30
```

Abridged (every day of the range is listed):

```json
{ "items": [
    { "day": "2026-11-24", "complete": false, "marked": false },
    { "day": "2026-11-29", "complete": false, "marked": true },
    { "day": "2026-11-30", "complete": true, "marked": true } ] }
```

Every day from `from` to `to`, both included, in order, at most **93 days** per call.
`complete`: the tree drank. `marked`: at least one item above 0 (a mark taken back to 0 does not
count). Days to come are `false`/`false`. Tap a day to open it with `GET …/days/{day}`. A bad
range (wrong format, `to` before `from`, more than 93 days) is 422 on `from` or `to`. The range
does not say which days are fast days.

---

## 7. Progress

### 7.1 The progress block (home screen)

```http
GET /v1/profiles/{profile_id}/progress
```

The same block as `progress` in the day response, for the home screen:

| Field | Meaning |
| --- | --- |
| `streak` | Days in a row; alive while today or yesterday counted |
| `longest_streak` | The best streak ever |
| `level`, `part` | Level 1-8, part 1-3 (section 7.4) |
| `complete_days`, `days_needed` | Complete days counted toward the current part, out of 120: «٤٧ من ١٢٠» |
| `streak_milestone` | Only on the mark that reached a milestone (section 7.2); null here |
| `tree` | The tree (section 7.3) |

### 7.2 Streak and milestones

- A day **counts for the streak** when at least one of the program's `streak.counted_items`
  (today `prayer_prime`, `prayer_compline`, `bible`) is marked above 0. It does not need to be
  complete.
- The streak is alive while today or yesterday counted; otherwise it shows 0.
- Milestones: 5, 15, 25, then every 10 days (35, 45…). The mark that reaches one carries
  `progress.streak_milestone`: celebrate then.

### 7.3 The tree

Draw it from the response; never calculate it.

```json
{ "stage": 2, "shape": "seed", "shape_part": 2, "shape_parts": 2, "endures_days": 7,
  "days_on_tree": 2, "next_stage_from": 3,
  "thirst": { "level": 2, "state": "thirsty", "hours": 17,
              "since": "2026-11-29T22:00:00.000Z", "dies_at": "2026-12-06T22:00:00.000Z" },
  "thirsty": true, "fruits": 0, "branches": 0, "dead": false, "planted_on": "2026-11-27" }
```

| Field | Meaning |
| --- | --- |
| `stage` | 1 to 30; **0** before the first complete day (no tree yet: `shape` and the rest null). Changes **only at midnight Cairo**, when a day closes, never at a mark. The first complete day plants a seed at once |
| `shape`, `shape_part`, `shape_parts` | The artwork: `shape` and its step (step 2 of 2 above) |
| `endures_days` | How many days this stage lasts without water |
| `days_on_tree`, `next_stage_from` | Closed complete days on this tree, and the count where the next stage starts (null on stage 30) |
| `thirst` | See below |
| `thirsty` | True while `thirst.state` is `thirsty`, `wilting` or `last_day` |
| `dead` | It died: the next complete day plants a new seed (stage 1) |
| `planted_on` | When this tree was planted |
| `fruits`, `branches` | Always 0 (fruit is a stage now). Kept in the contract; ignore |

**Shapes and stages** (from the program's `tree.stages`):

| Shape | Stages | Lasts without water |
| --- | --- | --- |
| `seed` | 1-2 | 7 days |
| `sprout` | 3-5 | 7 days |
| `seedling` | 6-8 | 6 days |
| `young_tree` | 9-11 | 5 days |
| `leafy_tree` | 12-15 | 4 days |
| `big_tree` | 16-20 | 4 days |
| `fruiting_tree` | 21-25 | 4 days |
| `perennial_tree` | 26-30 | 4 days |

**Thirst** starts when a day closes (midnight Cairo) without being complete, and is counted in
hours. A complete day waters it at once, whatever the level.

| `thirst` field | Meaning |
| --- | --- |
| `level` | 0 with no tree; 1 watered; up to 15 dead |
| `state` | `none` (no tree), `watered`, `thirsty` (first 24 hours), `wilting` (in between), `last_day` (the 24 hours before death), `dead` |
| `hours` | Whole hours since thirst started; 0 watered; null with no tree or a dead one |
| `since` | The midnight that closed the missed day |
| `dies_at` | When it dies unless a day is completed before. You may show a countdown to it |

Read the tree again after a mark, when the app comes to the foreground, and after midnight Cairo
(the stage and the thirst move then). Never advance it on the phone.

### 7.4 Levels and parts

- 8 levels, each of 3 parts; a part needs 120 complete days (`days_needed`). Names are in the
  program (`levels.names`).
- `complete_days` counts the complete days of the current part. The level and part move **at
  midnight**, never at a mark; a `level_up` notification tells the person (`data.level`,
  `data.part`).
- A servant may change the level from Church Admin: a `level_changed` notification arrives and
  the new part counts from tomorrow, from zero.

### 7.5 Medals

```http
GET /v1/profiles/{profile_id}/medals
```
```json
{ "earned": [ { "key": "streak_7", "category": "streak", "grade": "bronze", "awarded_on": "2026-11-30" } ],
  "locked": [ { "key": "streak_30", "category": "streak", "grade": "silver",
                "condition": { "type": "longest_streak", "at_least": 30 },
                "progress": { "value": 10, "goal": 30 } } ] }
```

- `earned` with the day each was awarded; `locked` with what earns it (`condition`) and how far
  the profile is (`progress.value` of `goal`: «لحد دلوقتي ١٠ من ٣٠»; may be null).
- `category`: `streak`, `complete_days`, `tree`, `fruits`, `level`. `grade`: `bronze`, `silver`,
  `gold`, `diamond`. `condition.type`: `longest_streak`, `complete_days`, `tree_stage`, `fruits`,
  `level`.
- **Names and art live in the app**, by `key`. Skip a key you do not know.
- Medals are judged a few seconds **after** a mark (or at the nightly close), never in the mark's
  answer. Refresh this screen when it opens. A `medal` notification also arrives. A medal is
  never taken back.

### 7.6 Confession and communion

```http
POST /v1/profiles/{profile_id}/sacraments
```
```json
{ "op_id": "f6220434-9b24-4dd8-98a0-1713db6285cc", "kind": "communion", "date": "2026-11-24" }
```
```json
{ "kind": "communion", "date": "2026-11-24", "source": "self",
  "last_confession": "2026-11-30", "last_communion": "2026-11-24" }
```

- `kind`: `communion` («حضرت القداس واتناولت»): any day in the **last 90 days**.
  `confession` («اعترفت النهارده»): **today only**. Another date is 422 on `date`
  ("a confession is recorded on its day").
- **Dates only**: no other field is accepted. Never send text about a confession.
- They do not change the day, the streak or the tree. The answer gives the latest date of each,
  from the app or from the church (`source`: `self` or `church_admin`).
- On Sundays the server may remind: `communion_reminder` after a week without communion,
  `confession_reminder` on the first Sunday of a month after a month without confession.

---

## 8. Notifications

**Every notification is a push from the server.** The app schedules nothing on the phone (no
local notifications): prayer-time reminders are pushes too, and the server skips items already
done.

### 8.1 Register the device

After every sign-in, and whenever FCM gives a new token (`onTokenRefresh`):

```http
POST /v1/devices
```
```json
{ "op_id": "e16ba89c-8ab8-4d6f-b373-29c47bc4c58f", "push_token": "<the FCM registration token>",
  "platform": "android" }
```
```json
{ "id": "01a22d0e-7f7a-7d2b-baa9-f168aba1761d", "platform": "android" }
```

- `platform`: `android` or `ios`. Keep `id` as this install's `device_id`.
- The same token again changes nothing and returns the same `id`; a token registered by another
  account on the same phone moves to this account.
- Register right after the exchange, even before the account has a profile, so the push that a
  join was approved reaches the phone.
- On sign-out send `device_id` with `POST /v1/auth/sign-out` (section 2.4). Or remove it alone:
  `DELETE /v1/devices/{device_id}` (204; 404 if it is not this account's).

### 8.2 The push payload

A notification is addressed to a **profile**, and reaches every device of every account linked
to it. Its **title is the profile owner's first name** (so on a family phone the user sees whose
it is); the body is the Arabic text. On Android pushes are grouped per profile.

`data` (all values are strings) always carries:

| Key | Use |
| --- | --- |
| `profile_id` | On tap, open the app **on that profile** (switch to it if needed) |
| `kind` | What it is (table below) |
| `inbox_item_id` | Mark it read with `POST …/inbox/{inbox_item_id}/read` when opened |

plus the kind's own keys:

| `kind` | When | Default time (Cairo) | Extra `data` | Open on tap |
| --- | --- | --- | --- | --- |
| `item_reminder` | Every hour, the items of today's rule still below target whose reminder time has come | Per item (8.5) | `items` (`"prayer_prime,bible"`), `day` | The day `day` |
| `tree_reminder` | The tree is on its last day and today is not complete | 20:00 | `day` | Home (the tree) |
| `communion_reminder` | Sunday, a week without communion | 12:00 | `day` | Sacraments |
| `confession_reminder` | First Sunday of a month, a month without confession | 12:00 | `day` | Sacraments |
| `fast_reminder` | The eve of a season fast, a station of the Great Fast, or a Wednesday/Friday fast | 07:00 | `day`, and `fast` or `station` (section 9.4) | The day `day` |
| `level_up` | A part or level was reached at midnight | — | `level`, `part` | Home |
| `level_changed` | A servant changed the level | — | — | Home |
| `medal` | Medals earned today (one notification per day; its text grows) | — | `medal_keys` (`"streak_7,complete_10"`) | Medals |
| `rule_changed` | A servant set a new rule | — | `effective_date` | Rule screen |
| `encouragement` | A servant encouraged the person (signed with his name) | — | `from` (the servant's name) | Inbox |
| `link` | The profile was linked to an account (a join approved, a second parent) | — | — | The profile |
| `library` | The priest added a book and chose to notify | — | `book_id` | Library |
| `edit_request` | The servant decided an edit request | — | `request_id`, `state` (`approved` / `rejected`) | Edit requests |

Handle a kind you do not know by opening the inbox. A kind whose feature is off for the
profile is not sent (`library` needs the library; `link` and `edit_request` are always sent; the
rest need the notebook). A profile that no account opens yet gets no notifications, so a
guardian who links later does not find old reminders.

### 8.3 The inbox and the bell

Every notification is also written to the inbox, even when the push never arrived.

```http
GET /v1/profiles/{profile_id}/inbox?limit=50
```
```json
{ "items": [ { "id": "01a22d0e-7d71-7b5a-b55b-8064aad1ab5a", "kind": "medal", "title": "أبانوب",
               "body": "أبانوب، مبروك! كسبت 2 ميداليات جديدة النهارده",
               "data": { "medal_keys": "streak_7,complete_10" },
               "created_at": "2026-11-30T15:24:14.057Z", "read_at": null } ],
  "next_cursor": null, "unread_count": 1 }
```

- Newest first. `limit` 1-100 (default 50). For older items pass `?cursor=<next_cursor>`;
  `next_cursor: null` is the last page. Send back only a `next_cursor` the inbox gave: anything
  else is 422 on `cursor` (reload from the first page).
- **The bell's counter is `unread_count`**: every unread notification of the profile, not only
  this page's. There is no "mark all read".
- Mark one read when it is opened:

```http
POST /v1/profiles/{profile_id}/inbox/{item_id}/read
```
```json
{ "op_id": "f8ef6f23-0844-44df-bedc-6c203dbab0bc" }
```

The answer is the item with `read_at` set. Doing it again changes nothing. An unknown item is
404.

### 8.4 Notification preferences

```http
GET /v1/profiles/{profile_id}/notification-prefs
```
```json
{ "items": [
    { "kind": "tree_reminder", "enabled": true, "time": "20:00" },
    { "kind": "level_up", "enabled": true, "time": null },
    { "kind": "medal", "enabled": true, "time": null },
    { "kind": "link", "enabled": true, "time": null },
    { "kind": "encouragement", "enabled": true, "time": null },
    { "kind": "rule_changed", "enabled": true, "time": null },
    { "kind": "level_changed", "enabled": true, "time": null },
    { "kind": "communion_reminder", "enabled": true, "time": "12:00" },
    { "kind": "confession_reminder", "enabled": true, "time": "12:00" },
    { "kind": "item_reminder", "enabled": true, "time": null },
    { "kind": "library", "enabled": true, "time": null },
    { "kind": "edit_request", "enabled": true, "time": null },
    { "kind": "fast_reminder", "enabled": true, "time": "07:00" } ] }
```

Every kind, on by default. Timed kinds (`tree_reminder`, `communion_reminder`,
`confession_reminder`, `fast_reminder`) have a Cairo hour; the others have `time: null`.
`item_reminder` turns **every** item reminder on or off at once (each item's own time is in 8.5).

Change only the kinds you send; `enabled` is required in each:

```http
PUT /v1/profiles/{profile_id}/notification-prefs
```
```json
{ "op_id": "6d07b22c-6adc-40ce-9be3-e002a0df5ccc",
  "items": [ { "kind": "tree_reminder", "enabled": true, "time": "21:00" },
             { "kind": "medal", "enabled": false } ] }
```

The answer is the full list. `time` must be on the hour (`"21:30"` is 422 on `items.0.time`).
An unknown kind, or a time on a kind that has none, is 422 on `items`. A kind that is off writes
neither an inbox item nor a push.

### 8.5 Item reminders

Each item of the rule has its own push reminder at a Cairo hour: the stage's default, which the
person may move or turn off.

```http
GET /v1/profiles/{profile_id}/item-reminders
```

Abridged (every item of the stage is listed):

```json
{ "items": [
    { "key": "prayer_prime", "enabled": true, "time": "06:00", "default_time": "06:00" },
    { "key": "prayer_sext", "enabled": false, "time": "12:00", "default_time": "12:00" },
    { "key": "bible", "enabled": true, "time": "07:00", "default_time": "21:00" },
    { "key": "jesus_prayer", "enabled": true, "time": null, "default_time": null } ] }
```

`time` null means no reminder (neither the stage nor the person set one).

```http
PUT /v1/profiles/{profile_id}/item-reminders
```
```json
{ "op_id": "4276d65b-e919-4068-a771-5363acc9adf5",
  "items": [ { "key": "bible", "enabled": true, "time": "07:00" },
             { "key": "prayer_sext", "enabled": false } ] }
```

Send only the items to change; `enabled` is required. `time: "07:00"` moves it, `time: null`
goes back to the stage's time, an absent `time` keeps the current one. A key the stage does not
offer is 422 on `items`. The answer is the full list.

Every hour the server sends **one** push per profile (`kind: item_reminder`) for the items of
today's rule that are still unfinished and whose hour has come, with their keys in
`data.items`. A finished item is never reminded.

---

## 9. Library, edit requests, points board, fasting reminders

### 9.1 Library («المكتبة»)

Needs the `library` feature (403 `feature_disabled` when the church turned it off).

```http
GET /v1/profiles/{profile_id}/library
```
```json
{ "items": [ { "id": "974ccde4-878f-4ec5-a198-bd4e7ede2b70", "title": "بستان الرهبان",
               "author": "آباء البرية", "category": "سير القديسين", "pages": 240,
               "note": "اقرأوا فصل كل يوم",
               "drive_url": "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing",
               "drive_file_id": "1AbCdEfGhIjKlMnOpQrStUvWxYz", "stages": [],
               "added_at": "2026-11-30T15:24:15.516Z", "fresh": true,
               "opened": false, "finished": false, "page": null, "opened_at": null, "finished_at": null } ] }
```

- The books for the profile's stage, newest first. `author`, `category`, `pages` and `note` may
  be null.
- `fresh`: show «جديد» (added in the last 7 days and not opened yet).
- `opened`, `page`, `finished`: this profile's own reading.
- The Core keeps no file. Open `drive_url` in the browser or the Google Drive app.

When the person opens the book (the first call marks it opened), and when the page or finished
changes:

```http
POST /v1/profiles/{profile_id}/library/{book_id}/reading
```
```json
{ "op_id": "19be9f55-dfd2-4c2f-ad45-e5dbfbe4fd7f", "page": 42 }
```

- `page`: 1 to the book's `pages`; absent keeps it, null clears it. Above the last page is 422
  on `page`.
- `finished`: `true` or `false`; absent keeps it. A finished book is worth 10 points
  (section 9.3).
- Send `{ "op_id": "…" }` alone when the book is only opened.
- The answer is the book with the new reading. A book not on this profile's shelf is 404.

### 9.2 Edit requests («اطلب تعديل بياناتك»)

The church's data (name, birth date, gender, school year, numbers) is read-only in the app.
The person asks the class servant to change it.

```http
POST /v1/profiles/{profile_id}/edit-requests
```
```json
{ "op_id": "1c5b184f-9e6b-4bde-81a8-dd8e45c5957a",
  "changes": { "study_year": 5, "father_phone": "01112345678" },
  "note": "نجحت وطلعت خامسة" }
```
```json
{ "id": "01a22d0e-8360-7a6d-a00d-f88aec2a108e", "state": "pending",
  "changes": { "study_year": 5, "father_phone": "+201112345678" },
  "current": { "name": "مينا عادل فهيم", "gender": "male", "birth_date": "2015-03-14", "study_year": 4,
               "father_phone": null, "mother_phone": null },
  "note": "نجحت وطلعت خامسة", "applied_in": null, "reason": null,
  "created_at": "2026-11-30T15:24:15.584Z", "decided_at": null }
```

- `changes` holds any of `name`, `birth_date`, `gender`, `study_year`, `phone`, `father_phone`,
  `mother_phone`, checked like the join form (name two to six words in Arabic letters, a past
  birth date, study year 1-18, Egyptian mobiles). `father_phone` and `mother_phone` may be null
  to clear them. Wrong fields are 422 on `changes.<field>`.
- Only the fields that differ are kept; when nothing differs, 422 on `changes`.
- `note`: optional, up to 300 characters.
- **One waiting request per profile**: another while one waits is **409**.
- `current`: the values when asked (numbers the church holds are not shown: null).

**List** (newest first, at most 20): `GET /v1/profiles/{profile_id}/edit-requests` answers
`{ "items": [ … ] }` with the same objects.

| `state` | Show |
| --- | --- |
| `pending` | Waiting for the servant; offer "withdraw" |
| `approved` | `applied_in: "core"`: changed already. `applied_in: "church_admin"`: the church will update its record, the app shows it after the next sync |
| `rejected` | With the servant's `reason` (may be null) |
| `withdrawn` | Withdrawn by the person |

**Withdraw** a waiting one: `POST /v1/profiles/{profile_id}/edit-requests/{request_id}/withdraw`
with `{ "op_id": "…" }`. The answer is the request with `state: "withdrawn"` (again: the same
answer). A request the servant already decided is 409; an unknown one 404.

The decision arrives as an `edit_request` notification (`data.request_id`, `data.state`).

### 9.3 Points board («النقط والترتيب»)

Needs the `leaderboard` feature (a `servant` profile has none).

```http
GET /v1/profiles/{profile_id}/leaderboard?period=year
```
```json
{ "study_year": 4, "period": "year", "from": "2026-09-11", "to": "2026-11-30",
  "rules": { "mark": 1, "complete_day": 2, "finished_book": 10 },
  "items": [
    { "rank": 1, "name": "مينا عادل", "points": 10, "me": true,
      "parts": { "items_done": 0, "items_points": 0, "complete_days": 0, "complete_days_points": 0,
                 "books": 1, "books_points": 10 } },
    { "rank": 2, "name": "جورج سامي", "points": 0, "me": false,
      "parts": { "items_done": 0, "items_points": 0, "complete_days": 0, "complete_days_points": 0,
                 "books": 0, "books_points": 0 } },
    { "rank": 2, "name": "كيرلس نبيل", "points": 0, "me": false,
      "parts": { "items_done": 0, "items_points": 0, "complete_days": 0, "complete_days_points": 0,
                 "books": 0, "books_points": 0 } } ],
  "me": { "rank": 1, "points": 10, "of": 3 } }
```

- `period`: `year` (since the last Nayrouz, the default) or `month` (since the 1st). Another
  value is 422 on `period`. `from` and `to` are the days counted.
- Everyone of the profile's **school year** in the church who uses the app, highest first.
  `name` is the first two names. Equal points share a rank (1, 2, 2, 4). `me: true` is the
  profile's own row; the `me` block gives its rank out of `of`.
- `rules` (show them as «النقط بتتحسب إزاي»): each item of a day that reached its target, a
  complete day on top, a finished book. `parts` is «نقطك جاية منين». Sacraments are not points;
  attendance is not counted yet.
- `study_year` null: the profile has no school year, so no board.

### 9.4 Fasting reminders

A `fast_reminder` push (default 07:00 Cairo, kind `fast_reminder` in the preferences) comes at
most once a day, for the first case that applies:

| Case | `data` |
| --- | --- |
| The eve of a season fast | `fast`: `Epiphany` (the Theophany paramoun), `Jonah`, `Lent`, `Apostles`, `SaintMaryFast`, `Christmas` |
| A station of the Great Fast | `station`: `kanuzSunday`, `temptationSunday`, `prodigalSonSunday`, `samaritanSunday`, `paralyticSunday`, `blindManSunday`, `palmSunday`, `covenantThursday`, `goodFriday`, `easter` |
| A Wednesday or Friday fast outside a season | Neither key |

`data.day` is always there. The title and body come from the server; use the keys only to
choose an icon or the screen to open. The calendar is the server's (E3traf's Coptic calendar).

---

## 10. Screen-by-screen checklist

`{p}` is the active `profile_id`; "today" is the Cairo date.

| Screen | Calls | Notes |
| --- | --- | --- |
| App start | Read stored tokens; `GET /v1/profiles` | 401 `token_expired`: refresh; refresh fails: sign-in screen |
| Sign-in (Google / Apple) | Firebase sign-in; `POST /v1/auth/exchange`; `POST /v1/devices` | `client_app: "makhdoum-app"`. Keep `account_id` and `device_id` |
| Opened from a class link / QR | Keep the `invite` token | Then the join form |
| Join form («انضم لفصلك») | `POST /v1/profiles/join` with `invite`, `gender`, `study_year` | 422 per field; `linked`: reload profiles and open `profile_id` |
| "Find me" without a link | `POST /v1/profiles/join` (name, birth date, phone, `role: "self"`) | Switch on `outcome`; twins: send `choice` with a new `op_id` |
| Waiting for your servant | `GET /v1/profiles/join-requests` | Refresh on a `link` push or on pull |
| "I have a code" | `POST /v1/profiles/claim` | 422: wrong, used or expired code |
| Sibling suggestion | `GET /v1/profiles/suggestions`; `POST …/suggestions/{id}/accept` | First names only |
| Profile picker | `GET /v1/profiles` (with `X-App-Version`) | Lock icon from `pin_protected`; tabs from `features` |
| PIN screen | `POST /v1/profiles/{p}/unlock` | On any 403 `profile_locked`; 30 minutes; 429 countdown |
| Home (tree, streak, level) | `GET /v1/profiles/{p}/progress`; `GET /v1/programs/{program_id}` (ETag) | Reload on foreground and after midnight Cairo |
| Today's notebook | `GET /v1/profiles/{p}/days/{today}`; `POST …/days/{today}/marks` | Draw only from the answer; celebrate `streak_milestone` |
| Week strip / day map | `GET /v1/profiles/{p}/days?from=&to=` (93 days at most); `GET …/days/{day}` | `editable` decides if the day can be marked |
| Yesterday (late marks) | `GET …/days/{yesterday}`; `POST …/days/{yesterday}/marks` | Open all of today; then 409 |
| Rule («قانوني») | `GET /v1/profiles/{p}/rule` | Read-only; show `upcoming` |
| Confession / communion | `POST /v1/profiles/{p}/sacraments` | Communion: last 90 days; confession: today |
| Medals | `GET /v1/profiles/{p}/medals` | Refresh on open; art by `key` |
| Points board | `GET /v1/profiles/{p}/leaderboard?period=year` or `month` | Only with feature `leaderboard` |
| Library | `GET /v1/profiles/{p}/library` | Only with feature `library` |
| Book | Open `drive_url`; `POST …/library/{book_id}/reading` | The first call marks it opened |
| Account («بياناتي») | `GET /v1/profiles/{p}/about`; `GET …/photo` (with the session) | Null fields: show what is there |
| Deacon / married | `PUT /v1/profiles/{p}/facts` | Absent keeps, null clears |
| Photo | `PUT …/photo?op_id=` (raw image, 300 KB at most); `DELETE …/photo` | Shrink first |
| Request a change | `POST /v1/profiles/{p}/edit-requests`; `GET …/edit-requests`; `POST …/{request_id}/withdraw` | One waiting at a time (409) |
| Who follows me | `GET /v1/profiles/{p}/followers` | |
| Notification bell | `GET /v1/profiles/{p}/inbox` | Counter from `unread_count` |
| Inbox | `GET …/inbox?cursor=`; `POST …/inbox/{item_id}/read` | Only a `next_cursor` the server gave |
| Push tap | Switch to `data.profile_id`; `POST …/inbox/{data.inbox_item_id}/read`; open by `data.kind` | Section 8.2 |
| Notification settings | `GET` / `PUT /v1/profiles/{p}/notification-prefs` | Hours `HH:00` Cairo |
| Prayer reminders | `GET` / `PUT /v1/profiles/{p}/item-reminders` | `time: null` resets to the stage time |
| Profile PIN settings | `PUT /v1/profiles/{p}/pin` | `pin: null` removes it |
| Leave this profile | `DELETE /v1/profiles/{p}/links/{account_id}` | 409 on the last link |
| Delete this profile's data | `DELETE /v1/profiles/{p}/data` (`confirm`: the first name) | For every account; reload profiles |
| Sign out | `POST /v1/auth/sign-out` (`device_id`); Firebase sign-out | Clear tokens, queue and cache |
| Delete my account | `DELETE /v1/account` (`confirm: "DELETE"`); delete the Firebase user | Final |
| FCM token refresh | `POST /v1/devices` | Same `id` for the same token |
| Back online | Replay the mark queue in order with the original `op_id`s | 409: drop the mark, reload the day |
