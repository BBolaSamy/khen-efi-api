# Core API for the apps

Everything a Flutter developer needs to call the Core. The contract itself is `openapi.json`
(Swagger UI at `/docs` on local and staging). This page explains the flows and the rules.

**The Dart client is generated** from `openapi.json` into `core_domain` (design section 4):
models and calls. Generate from the `openapi.json` of the `khen-efi-api` release the app targets,
commit the output, and let the app's CI regenerate and fail on any difference. Every operation
has an `operationId` (`Notebook_mark`, `Profiles_list`...) and every body a named schema, so
the generated names are stable. Write by hand only what the contract does not hold: the
offline queue, the session renewal (refresh, then exchange again) and a new `op_id` per write.

## Files here

| File | What it is |
| --- | --- |
| `khen-efi-api.postman_collection.json` | Every endpoint, one folder per flow, each with real example responses (success and every refusal) |
| `local.postman_environment.json` | Your machine: API on `localhost:3000`, Firebase Auth Emulator on `127.0.0.1:9099` |
| `staging.postman_environment.json` | Staging: set `base_url` once the domain exists; sign in with the real Firebase app |
| `church-admin-backend.md` | The one-page brief for Church Admin's backend developer: what he gets, builds and sends back |
| `examples.json` | The raw recorded calls the collection is built from. Do not edit |

The examples are recorded from the end-to-end test suite (`npm run postman:record`), so they
are what the server really returns. Tokens in examples are cut short.

## Try it in Postman (local)

1. Start the backend: see the repository README (database, `npm run emulator:auth`, `npm run start:dev`).
2. Import the collection and the local environment; select **Core local**.
3. Run **0. Local setup → Sign in on the Firebase Auth Emulator**. It stores `id_token`.
4. Run **2. Auth → Exchange**. It stores `access_token` and `refresh_token`.
5. Run **3. Profiles → Create a test profile**, then everything under **4** and **5**.
6. For linking: run **10. Integration** first (it needs `integration_key`, the same value as
   `INTEGRATION_API_KEY` in your `.env`), then **8. Linking**. The Church Admin calls in **9**
   use `servant_access_token`: sign in with a synced Church Admin user and put its access token
   there. `cohort_id` is the Core's id of a cohort.

Or all at once: `npx newman run docs/api/khen-efi-api.postman_collection.json -e docs/api/local.postman_environment.json`.

## The flows

### Sign-in and the session

1. Sign in with Firebase in the app (Google or Apple for the makhdoum app; email and password
   in Church Admin). Take the Firebase **ID token**.
2. `POST /v1/auth/exchange` with `id_token` and `client_app` (`makhdoum-app` or `church-admin`).
   You get `access_token` (15 minutes), `refresh_token` and `account_id`. Keep the tokens in
   secure storage; keep `account_id` to leave a profile later.
3. Send `Authorization: Bearer <access_token>` on every call.
4. When a call answers **401 `token_expired`**: `POST /v1/auth/refresh` with the refresh token,
   store **both** new tokens, retry the call **once**.
5. A refresh token works once. Sending an old one revokes the whole session: the user signs in
   again. Never refresh in parallel from two places with the same token.
6. Church Admin: **403 `user_not_provisioned`** means the user is not synced to the Core yet:
   show "your account is still being prepared".
7. **Sign out («تسجيل الخروج»):** `POST /v1/auth/sign-out` with `op_id` and this install's
   `device_id`: the session ends on the server (its refresh token stops working) and the install
   stops receiving pushes. Then sign out of Firebase and clear the stored tokens.
8. **Delete the account («احذف حسابي»):** `DELETE /v1/account` with `op_id` and
   `confirm: "DELETE"` (typed by the user). Final: the account, its sessions and devices, and
   the data of every profile no other account opens (a profile written in the app goes
   entirely; a Church Admin person stays in the church, empty). Then delete the Firebase user
   (`currentUser.delete()`). Church Admin accounts are managed in Church Admin (403).

### Profiles

- `GET /v1/profiles` is the profile picker: `stage` decides the skin, `features` decides the tabs
  (ignore keys you do not know). Send your version in `X-App-Version` (`1.4.0`): features your
  version cannot show are left out. Remember the chosen profile; switching reloads everything.
- A feature that is off answers its routes with **403 `feature_disabled`**: hide the tab.
- **Delete a profile's data** (settings screen): `DELETE /v1/profiles/{id}/data` with the
  profile's first name typed by the user as `confirm`. It is final; show what will go.
- **Account screen («بياناتي»):** `GET /v1/profiles/{id}/about`: `gender` (for the app's
  wording, كمّلت / كمّلتي), `study_year` and `next_study_year` with `moves_up_on` (the next
  Nayrouz: «هتطلع … في عيد النيروز»), `church`, `classes` and their `servants` by name
  («خادمك»: only the servants whose assignment covers this person, as a boys' or girls'
  servant of the class). Any of them may be null or empty: show what is there.
- **Points and the board («النقط والترتيب»):** `GET /v1/profiles/{id}/leaderboard?period=year`
  (or `month`): everyone of the profile's school year who uses the app, highest first, each with
  `rank` (equal points share it), `name`, `points` and `parts` (where they come from), `me` on
  the profile's own row, and `rules` (what each thing is worth). No attendance yet. Church
  Admin: `GET /v1/leaderboard?study_year=&period=` gives the years of the people the servant
  follows within his assignment's scope (`study_years`); their rows carry `person_ref`. Only
  people who have the board (feature `leaderboard`) are on it; a board switched off for the
  people he follows is **403 `feature_disabled`** there too.
- **What the person sets («بياناتي»):** `PUT /v1/profiles/{id}/facts` with `deacon`,
  `married`, `marriage_date` (absent keeps, null clears; a marriage date needs married).
  The photo: `PUT /v1/profiles/{id}/photo?op_id=…` with the image itself as the body
  (`Content-Type: image/jpeg`, `image/png` or `image/webp`, at most 300 KB: shrink it first),
  `GET` it with the session, `DELETE` to remove it. `GET …/about` carries them with `photo_url`
  and `photo_updated_at` (refresh a cached photo when it changes). Only the profile's own
  accounts see the photo.
- **Edit requests («اطلب تعديل بياناتك»):** `POST /v1/profiles/{id}/edit-requests` with
  `changes` (any of `name`, `birth_date`, `gender`, `study_year`, `phone`, `father_phone`,
  `mother_phone`) and an optional `note`. Only what differs is kept; one request waits at a
  time (409). `GET` lists them with `state`; `approved` with `applied_in: church_admin` means
  Church Admin changes the record and the next sync shows it. `POST …/{request_id}/withdraw`
  withdraws a waiting one. Church Admin: `GET /v1/cohorts/{id}/edit-requests` (the people the
  servant follows, within his assignment's scope: a boys' servant does not see a girl's), then
  `POST /v1/edit-requests/{id}/approve` or `/reject` (with an optional `reason`; 403 outside
  his scope).
- **Library («المكتبة»):** `GET /v1/profiles/{id}/library` lists the books for the profile's
  stage, newest first, each with `drive_url` (open it in the browser or Drive app), `fresh`
  («جديد»), and the profile's own `opened`, `page`, `finished`. Call
  `POST /v1/profiles/{id}/library/{book_id}/reading` with `op_id` when it opens the book (the
  first call), and with `page` or `finished` when they change. The Core keeps no file. Every
  `op_id` is kept: an older one resent after a newer one answers its first result and changes
  nothing.
  Church Admin: the priest adds with `POST /v1/library/books` (403 for a servant; with
  `notify`, the push says his `notify_text`, or a generic text) and removes
  with `DELETE /v1/library/books/{id}`; every servant lists them with `opened_count` and
  `finished_count` at `GET /v1/library/books` (**403 `feature_disabled`** when the library is
  off everywhere he serves, or in the whole church for the priest).
- Every notebook call names the profile in the path: `/v1/profiles/{profile_id}/...`.
  A profile the account may not open answers **403 `forbidden`**.
- `POST /v1/dev/profiles` (local and staging only) still creates a test profile linked to you,
  already enrolled in its stage, without any linking.

### Linking a child (makhdoum app)

1. **Join form:** the child's three or four names (Arabic letters only), birth date, and one
   phone (the child's, the father's or the mother's). `POST /v1/profiles/join` with an `op_id`.
   A birth date that has not passed (or before 1900) is 422 with field `birth_date`. When
   only one person matches the phone, the birth date and the names, a brother or sister who
   shares the parents' number does not stop the link.
2. Switch on `outcome`:
   - `linked`: open `profile_id` now (reload `GET /v1/profiles`). The class servant confirms
     later; if he rejects, the profile leaves the picker.
   - `pending`: "waiting for your servant". It appears in the picker once he approves.
   - `not_found`: "we could not find him, talk to your servant".
   - `which_one`: twins. Show `choices` (first names only) and send the join again with
     `choice` and a **new** `op_id`.
3. The answer never contains a name (except the twin choices) or anything that was not typed.
4. Five attempts per account per day, and 20 per network address per day (`429 rate_limited`
   after that). The account's limit always answers `retry_after_seconds: 86400`.
4b. A child with his own phone links his own account with `role: self`; below the church's
   minimum study year (default sixth primary) that is refused (422, field `role`) and a
   guardian links him.
5. **Class invite:** when the app is opened from a class link or QR code, send its token as
   `invite` with the join. Matching stays inside that class.
6. **Siblings:** after a link, `GET /v1/profiles/suggestions` lists unlinked brothers and
   sisters by first name ("is this also your child?"). `POST .../suggestions/{id}/accept`
   answers like a join.
5b. **A profile the person writes (the app's join form):** from the class link, send the join
   with `invite`, `gender` (`male`/`female`), `study_year` (1-18: 1-6 primary, 7-9 prep,
   10-12 secondary, 13-18 university), their own `phone`, and optionally `father_phone` and
   `mother_phone`. It **opens at once** (`outcome: linked` with `profile_id`): the class link is
   the servant's approval. It continues the person Church Admin holds when that is safe, or is
   a new profile on its school year's stage, in the class. `GET /v1/profiles/join-requests`
   lists the account's last 20 requests, newest first: `pending`, `provisional` with
   `profile_id` (linked at once, the servant has not confirmed yet), `approved` with
   `profile_id`, or `rejected`. Half a profile (gender without study_year),
   no class link, a name of fewer than two words (or more than six), or a number that is not
   an Egyptian mobile: 422 with the field.
7. **"I have a code":** a servant who is also a parent opens his servant notebook here with the
   code Church Admin shows him: `POST /v1/profiles/claim`. A wrong, used or expired code is 422.
8. **Leave a profile:** `DELETE /v1/profiles/{id}/links/{account_id}` with your own
   `account_id`. The last link of a profile cannot be removed (409).

### Church Admin: link requests, invites and codes

- `GET /v1/cohorts/{id}/link-requests`: what the guardian typed next to what Church Admin holds
  (`phone_matches`: whose number), the `tier`, `twin`, and `source` (`join`, `sibling` or
  `written`; a written profile opens at once, so it is not waiting here).
  Only a servant assigned to the cohort (or the priest) may call it; others get 403. It lists
  the requests of the people within his assignment's scope (boys, girls, study year).
- `POST /v1/link-requests/{id}/approve` (send `person_ref` when `held` proposes several; the
  person linked must be one he follows, or 403), `.../reject` (removes a provisional link and
  deletes its marks, from the class list too), and
  `POST /v1/cohorts/{id}/link-requests/approve-all` (every high-tier provisional link of the
  people he follows).
- `POST /v1/cohorts/{id}/invite`: a token for a class link or QR code (30 days).
- `POST /v1/profiles/{id}/claim-code` on the servant's own profile: a code for 10 minutes.

### Church Admin: follow-up (design section 12, part C)

- `GET /v1/cohorts`: the cohorts the servant may follow; show the Notebook button only for
  people of these. A leader with `follow_servants` and the priest also get `kind: servants`
  (the servants of a service): the same summary and person screens work on them.
- `GET /v1/cohorts/{id}/summary`: one row per member (`person_ref`, linked, marked today,
  complete days of the last 7, streak, level, `needs_encouragement`, `tree_thirst_state`
  (`last_day`: «النهارده آخر يوم لشجرته») and `last_communion`). `marked_today` agrees with the
  notebook: a mark taken back to 0 is not a mark. Join on `person_ref` with the names Church
  Admin already has. A `person_ref` that starts with `core:` is someone who joined from a class
  link: Church Admin does not hold him, so it has no name for him (show «انضم من الأبلكيشن»).
  The Core gives his name in two places only: the board (`name`, the first two names) and his
  edit requests (`display_name`).
- `GET /v1/people/{ref}/summary` and `.../days/{day}`: read-only, progress only. The summary's
  `contact` (birth date, numbers the person wrote) is optional: show what is there.
- `GET /v1/people/{ref}/days?from=&to=` («آخر ٧ أيام») and `GET /v1/people/{ref}/medals`
  (his medals, with progress; no sharing).
  `404 person_not_synced` → "still being prepared"; `linked: false` → "has not activated the
  app yet".
- `GET` / `PUT /v1/people/{ref}/rule` (Rule screen; PUT needs `set_rule`), and
  `PUT /v1/people/{ref}/level`.
- `POST /v1/cohorts/{id}/encourage`: named people or `all_needing`, your words or the
  template. Unlinked people are reported back in `skipped`. The same `op_id` again answers
  the first result, sends nothing and does not count against the 5 a day.
- Every read of someone else's data is logged; the makhdoum sees his followers with
  `GET /v1/profiles/{id}/followers`. `docs/routes.md` marks `GET /v1/cohorts/{id}/link-requests`
  as reading another person's data for its access rule, but it writes no `access_log`: it shows
  what a guardian typed, not notebook data (assumption 116).

### The dashboard (core-admin)

Sign in with `client_app: core-admin` (Church Admin's users; the admin permission comes with
the user sync). `GET /v1/admin/features` (the church, each stage and each service against each
feature), `PUT .../church|stages/{stage}|cohorts/{id}/features/{key}`, `GET` and
`PUT /v1/admin/settings/{key}`, and `GET /v1/admin/integrity` for the restore drill.
`scripts/features.ts` calls the feature routes until the dashboard exists.

### Church Admin backend (integration)

The full guide, with every body, retries and the first migration: `docs/church-admin-sync.md`.

Server to server, with `X-Integration-Key`, never a user session. Every call is a `PUT` of the
full record with its `updated_at`; repeating it, or sending an older one, changes nothing
(`applied: false`). Order does not matter: a user or an assignment that points to a person or
cohort not yet synced answers **202** and is applied when it arrives.

| Call | Sends |
| --- | --- |
| `PUT /v1/integration/cohorts/{ref}` | name, kind (service, class, group), parent_ref, study_year |
| `PUT /v1/integration/people/{ref}` | name, gender, birth_date, study_year, family_ref, phones (self, father, mother), deleted |
| `PUT /v1/integration/assignments/{ref}` | kind (membership, servant, priest), person_ref, cohort_ref, scope, permissions, deleted |
| `PUT /v1/integration/users/{uid}` | person_ref, state (approved, pending, disabled), admin (Church Admin's admin permission: kept, opens nothing since S-106; absent means `false`); the email is not kept |
| `PUT /v1/integration/people/{ref}/sacraments` | confession and communion dates |
| `POST /v1/integration/reconcile` | every ref and its updated_at, per kind, in pages |

Messages from the Core to Church Admin (`coreEvents`): `docs/church-admin-events.md`.

### PIN

- `pin_protected` in the profile list shows a lock. A call on a locked profile answers
  **403 `profile_locked`**: show the PIN screen, then `POST .../unlock` with the PIN. The unlock
  lasts 30 minutes for this session.
- Three routes work on a locked profile: `POST .../unlock`, removing a link
  (`DELETE .../links/{account_id}`) and `DELETE .../data`.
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
- `progress.tree` (the owner's tree rules, 27 November 2026). Draw it; never calculate it:
  - `stage` 1 to 30 (0: no tree yet; the first complete day plants a seed at once). It changes
    only at midnight Cairo, when the day closes, never at a mark.
  - `shape` (`seed`, `sprout`, `seedling`, `young_tree`, `leafy_tree`, `big_tree`,
    `fruiting_tree`, `perennial_tree`) with `shape_part` of `shape_parts`: the artwork to show.
  - `days_on_tree` and `next_stage_from`: closed complete days now, and where the next stage
    starts (null on stage 30). `endures_days`: days this stage lasts without water.
  - `thirst`: `level` 0 with `state: none` when there is no tree yet, then 1 (watered) to 15
    (dead); `state` is `none`, `watered`, `thirsty` (first
    24 hours), `wilting`, `last_day` (24 hours before death) or `dead`; `hours` since it
    started; `since` (the midnight that closed a missed day) and `dies_at`. Show a countdown
    from `dies_at` if you like; read the tree again after a mark or at midnight for the new
    state. A complete day waters it at once.
  - `thirsty` is true while `thirst.state` is thirsty, wilting or last_day. `dead`: the next
    complete day plants a new seed. `fruits` and `branches` are always 0 (fruit is a stage).
- **Week strip and day map:** `GET /v1/profiles/{id}/days?from=YYYY-MM-DD&to=YYYY-MM-DD`
  (at most 93 days): every day with only `day`, `complete` (the tree drank) and `marked`. Days
  to come are `false`. The range does not say which days are fast days. Open one with
  `GET .../days/{day}`.
- `progress.complete_days` counts toward the current `part` of the `level`, out of `days_needed`.
  Levels move at midnight; `level.up` reaches the app as a notification (milestone 3).
- The church's calendar is the server's, as E3traf's (S-089, assumption 221). The server
  decides, and the day response leaves items out: on a Saturday or Sunday the day has no
  `metanoia`, and `fasting` is there only on a day the church fasts (never a Saturday or Sunday
  but Holy Saturday). Draw the day's items as they come; never work out fast days in the app.
  The program marks those items with `calendar`.

### The rule

- `GET /v1/profiles/{id}/rule` lists, for each weekday (0 = Sunday), the items that apply and
  their targets. `source: "personal"` means a servant or the priest set it, in force since
  `effective_date`. `set_by` has only `kind` (`program` or `account`) and `account_id`, no
  name: show generic wording («القانون ده حدده خادمك»), not who. The makhdoum cannot edit it.
- The day response already follows the rule of that day; use the rule screen only to show it.
- `upcoming` is the next rule a servant already set to start after today (from
  `upcoming.effective_date`), or null: show «قانون جديد من …». The same block is in Church
  Admin's `GET /v1/people/{ref}/rule` and in the answer of its `PUT`.

### Confession and communion

- `POST /v1/profiles/{id}/sacraments` with `op_id`, `kind`, `date`: communion any day in the
  last 90 days, confession today only. Dates only: never send any text.
- They do not change the day, the streak or the tree. The response gives the last date of each.

### Progress and medals

- `GET /v1/profiles/{id}/progress` is the home screen: the same block as the day response.
- `GET /v1/profiles/{id}/medals`: `earned` with dates, `locked` with what earns them and
  `progress` (`value` of `goal`: «لحد دلوقتي ٤٧ من ٦٠»). Medals
  arrive a few seconds after the mark that earns them, so refresh the medals screen when it
  opens rather than expecting them in the mark's answer. A medal is never taken back.

### Offline

- Make a new `op_id` (UUID) per mark and store it **with** the mark in the offline queue.
- Send the queue in order when the connection returns, each with its **original** `op_id`. A
  mark the server already has answers 200 with the first result, whatever the tree's thirst
  was then; nothing is applied twice.
- Today and yesterday are editable (yesterday for 24 hours after it ends); the day response
  says so in `editable`. An older day answers **409 `conflict`**: drop that mark from the
  queue and reload the day.

### Devices, push and the inbox

- After sign-in (makhdoum app), `POST /v1/devices` with the FCM token; send it again when FCM
  gives a new one. Keep the returned `id` and `DELETE /v1/devices/{id}` on sign-out.
- A push carries `data.profile_id` (open the app on that profile), `data.kind` and
  `data.inbox_item_id`. Its title is the profile owner's first name.
- Every notification is also in `GET .../inbox` (newest first, cursor paging), even when the
  push never arrived. `POST .../inbox/{item}/read` marks it read. Send back only the
  `next_cursor` the inbox gave: anything else is 422 with field `cursor` (reload from the
  first page). A profile no account opens yet gets no notifications, so a guardian who links
  later does not find old reminders.
- `GET` and `PUT .../notification-prefs`: each kind on or off; timed kinds have a Cairo hour
  (`HH:00`). Server reminders: `tree_reminder` (default 20:00, only when the tree is on its
  last day, `thirst.state: last_day`), and on Sunday
  `communion_reminder` and `confession_reminder` (default 12:00), `fast_reminder` (default
  07:00: «تذكيرات الصوم» on a Wednesday or Friday fast, the eve of each season fast with
  `data.fast` (E3traf's keys: `Epiphany`, `Jonah`, `Lent`, `Apostles`, `SaintMaryFast`,
  `Christmas`), and the stations of the Great Fast with `data.station` (its Sundays
  `kanuzSunday`, `temptationSunday`, `prodigalSonSunday`, `samaritanSunday`,
  `paralyticSunday`, `blindManSunday`, then `palmSunday`, `covenantThursday`, `goodFriday`,
  `easter`)). `item_reminder` turns every item
  reminder on or off at once. Other kinds: `library` (a new book), `edit_request` (the
  servant's decision).
- **Every reminder is a push; schedule nothing on the phone** (design section 13). Each item of
  the rule has a reminder at a Cairo hour: `GET .../item-reminders` lists the stage's items with
  `time` and `default_time`; `PUT .../item-reminders` moves one (`time: "07:00"`), turns it off
  (`enabled: false`) or resets it (`time: null`). The server sends one push per hour for the
  items still unfinished, `kind: item_reminder`, with the item keys in `data.items`
  (`"prayer_prime,bible"`), so a finished item is never reminded.
- The bell's counter: `unread_count` in every inbox page (all the profile's unread
  notifications, not only the page's).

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
