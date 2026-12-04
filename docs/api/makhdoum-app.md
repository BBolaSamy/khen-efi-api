# Khen Efi, the makhdoum app: API integration guide

Since 1 December 2026 the product is **Khen Efi** («خين اتفي», a Coptic word): the app is shown
as Khen Efi, and the backend is Khen Efi Core, "the Core" on this page. The technical names
stay as they were (`makhdoum-app`, `church-admin`, `coreEvents`, `X-Core-*`, the `core:` refs).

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

0. [Start here: hand-off](#0-start-here-hand-off)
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

## 0. Start here: hand-off

You already have the makhdoum app (`Peter-Eshak-Abdo/makhdoum`, branch `main`). This section
says what to change in it, in order, so it runs against the real Core. Sections 1 to 9 are the
reference; section 10 maps every screen of the app to its calls.

- Line numbers are at commit `8ed0d2a`. Paths start at the repo root, with three short forms:
  `core_domain/…` is `packages/core_domain/lib/src/…`, `skin_kit/…` is
  `packages/skin_kit/lib/src/…`, `features/…` is `lib/features/…`. Every file name cited here is
  unique in the repo, so later mentions give the file name alone.
- Severity: **breaks** (the call fails, or the screen shows nothing or wrong data), **degrades**
  (it works, but part of the screen or behaviour is lost), **cosmetic** (logs and labels only).

### 0.1 What you get

| What | Value |
| --- | --- |
| Staging `base_url` | `https://139-99-105-53.sslip.io` |
| Swagger UI | `https://139-99-105-53.sslip.io/docs`. The contract is `openapi.json` |
| Postman | `makhdoum-app.postman_collection.json` with `staging.postman_environment.json` (or `local.postman_environment.json`): see [Postman](#postman) |
| Firebase project | `makhdoum-staging` (Google and Apple sign-in, FCM) |
| `client_app` | `makhdoum-app` |
| Test profiles | `POST /v1/dev/profiles` on local and staging, never from release builds: see [Test profiles](#test-profiles-local-and-staging) |
| What this app's session may call | The scopes `profiles`, `notebook` and `devices`: every route on this page |

- CORS does not apply: the mobile app is not a browser.
- **Supervision is not this app's.** The servant tabs of `ServantShell`
  (`features/servant/presentation/screens/servant_shell.dart`) belong to Church Admin. A
  `makhdoum-app` session that calls a supervision route gets **403 `forbidden`** ("This client
  app may not call this route"), and `ServantShell` opens only with a `supervision` feature
  (`servant_shell.dart:18-20`) that the server never sends. In this app a servant gets the
  learner shell in the servant skin and their own notebook ("I have a code",
  [section 5.6](#56-i-have-a-code-a-servants-own-notebook)). Leave `ServantShell`,
  `SupervisionApi` and `LeaderboardApi.forCohort` out of this app.

### 0.2 Day one: point the app at staging

1. **Run against staging.** The base URL is a dart-define (`lib/core/config.dart:6`), made the
   base URI at `lib/bootstrap.dart:203-209`; every path is resolved against it
   (`core_domain/platform/core_http.dart:106-107`).

   ```sh
   fvm flutter run -d <device> --dart-define=CORE_API_BASE_URL=https://139-99-105-53.sslip.io
   ```

   - **Drop `USE_MOCK_API`.** Mock mode (`config.dart:11`, `bootstrap.dart:129`) skips
     Firebase (`bootstrap.dart:186`) and answers from `FakeCoreServer`
     (`lib/core/di.dart:118-146`), which follows an older contract (section 0.5).
   - `R2_ASSETS_BASE_URL` and `APP_LINK_DOMAIN` are optional. HTTPS already passes the release
     check (`config.dart:28`).
2. **Configure Firebase.** The repo has no `firebase_options.dart`, `google-services.json` or
   `GoogleService-Info.plist` (open blocker B-07-1, `docs/STATUS.md:43`).
   - Run `flutterfire configure --project=makhdoum-staging` for the Android app
     `com.AndroidQuartz.makhdoum` (`android/app/build.gradle.kts:64`) and the iOS bundle
     `com.AndroidQuartz.makhdoum` (`ios/Runner.xcodeproj/project.pbxproj:387`).
   - Pass the generated options in `lib/platform/firebase_bootstrap.dart:8`:
     `Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform)`. Today it runs
     without options and a failure is only reported (`:9-13`), so the app runs signed out.
     Without options Android also needs the Google Services Gradle plugin, which
     `android/app/build.gradle.kts:5-8` does not apply.
   - Keep the bootstrap options of `lib/main.dart:5-8` (`initFirebase: true`): they start
     Firebase (`bootstrap.dart:186-188`) and wire the Firebase sign-out
     (`bootstrap.dart:243-245`).
   - In the Firebase console: add the Android SHA-1 and SHA-256 fingerprints (Google sign-in)
     and the Sign in with Apple capability on iOS.
3. **The client-app key.** In `core_domain/platform/core_config.dart:21-24` set
   `ClientMode.makhdoum => 'makhdoum-app'` and `ClientMode.churchAdmin => 'church-admin'`. Today
   `makhdoum` is refused: 422 on `client_app` ("client_app is not registered").
4. **The exchange body.** In `core_domain/identity/data/auth_api.dart:18-22` send exactly
   `{'id_token': idToken, 'client_app': config.appId}`. Drop `app` and `app_version`: an unknown
   field is 422.
5. **The profile list.** Do item 3 of section 0.4 (`profiles_api.dart:21` reads `profiles`; the
   server sends `items`). Without it the app sees no profile and opens the joining flow.
6. **A profile to work with.** Until joining is fixed, make one on your own account: sign in on
   a debug build, paste the Firebase ID token into Postman (`id_token`), run the exchange, then
   "Create a test profile" (`POST /v1/dev/profiles`). Restart the app: the picker shows the
   profile and the home screen loads.

Then go through section 0.4 in order.

### 0.3 Where authentication plugs in

The flow is built and mostly right. Walk it in this order; section 2 is the reference.

1. **Firebase sign-in.** `features/auth/presentation/screens/sign_in_screen.dart:37` calls
   `FirebaseAuth.instance.signInWithProvider` with Google (`:109`) or Apple (iOS only, `:115`),
   then `SessionCubit.signedIn()` (`:40`). *Right as built*, once Firebase is configured (0.2).
2. **The ID token.** `SessionCubit.signedIn`
   (`core_domain/identity/state/session_cubit.dart:63-83`) takes it with
   `fetchIdToken(forceRefresh: false)` (`:66`), which is `firebaseIdToken`
   (`lib/platform/firebase_id_token.dart:16-20`), injected at `lib/bootstrap.dart:213`.
   *Right as built.*
3. **`POST /v1/auth/exchange`.** `AuthApi.exchange`
   (`core_domain/identity/data/auth_api.dart:17-29`) sends it without a bearer. *Change* the
   body and the key (0.2, steps 3 and 4). The answer is read by `TokenPair.fromJson`
   (`core_domain/identity/domain/token_pair.dart:19-37`): `access_token`, `refresh_token`,
   `expires_in`, `account_id`. *Right.* A refusal leaves the session `Unavailable`
   (`session_cubit.dart:78-81`).
4. **Token storage.** `SessionManager.storeTokens`
   (`core_domain/identity/data/session_manager.dart:73-87`) writes four keys
   (`session_keys.dart:2-5`) to `flutter_secure_storage` through `SecureStoreAdapter`
   (`lib/platform/secure_store.dart:4-20`). `restore` reads them back at launch
   (`session_manager.dart:46-71`, `session_cubit.dart:48-61`). *Right as built.* `account_id` is
   stored too: you need it to leave a profile ([5.7](#57-leaving-a-profile)).
   *Add* here: once `signedIn` reaches `Ready` (`session_cubit.dart:69-75`), register the device
   (`POST /v1/devices`, [8.1](#81-register-the-device)) and keep its `id` in secure storage as
   `device_id`. Register again at each launch with stored tokens and on FCM `onTokenRefresh`.
5. **The bearer.** `CoreHttp` takes `validAccessToken()`
   (`core_domain/platform/core_http.dart:113-116`) and sets `Authorization: Bearer`
   (`:159-161`). It refreshes ahead when less than 60 seconds remain
   (`session_manager.dart:103-107`). *Right as built.* *Change* the headers at
   `core_http.dart:147-153`: send `X-App-Version` as `MAJOR.MINOR.PATCH` instead of
   `X-Client-Version` (`lib/platform/app_version.dart:5` makes `0.1.0+1`: drop the `+1`). The
   server ignores `X-Client-App`.
6. **A 401 and the single-flight refresh.** A 401 on any path outside `/v1/auth/` calls
   `refreshAfterUnauthorized` and replays the call once (`core_http.dart:215-235`).
   `_refreshOnce` (`session_manager.dart:123-125`) runs one refresh; the other calls wait for it,
   and a call whose token was already replaced retries with the new one (`:116-118`).
   `AuthApi.refresh` sends `{refresh_token}` (`auth_api.dart:31-39`) and both new tokens are
   stored (`session_manager.dart:142-143`). When the refresh is refused it exchanges a fresh
   Firebase token (`:149-152`); when that fails too it clears the tokens and signs out
   (`:164-169`). The offline queue pauses on `SessionExpired`
   (`core_domain/notebook/data/offline_queue.dart:363-371`) and resumes once tokens are stored
   (`core_domain/composition/core_domain_factory.dart:118`). *Right as built*: this is
   [section 2.3](#23-handling-401). It does not tell `token_expired` from `unauthenticated`,
   which is fine.
7. **Sign-out.** `SessionCubit.signOut` (`session_cubit.dart:93-115`), called from «خروج»
   through `lib/app.dart:363-373`, erases the local data, clears the tokens and signs out of
   Firebase (`firebaseSignOut`, `firebase_id_token.dart:23-26`). *Right*, except the server
   call: `AuthApi.logout` (`auth_api.dart:41-54`) posts `{refresh_token}` without a bearer to
   `/v1/auth/logout`, which does not exist, and swallows the 404. The session lives on (its
   refresh token works up to 30 days) and the phone keeps getting pushes. *Change* it to
   `POST /v1/auth/sign-out` **with** the bearer and `{op_id, device_id}`
   ([2.4](#24-sign-out-تسجيل-الخروج)), still called before the tokens are cleared
   (`session_cubit.dart:96-98`). This is item 4 of section 0.4.
8. **Account deletion.** *Not built.* Add «احذف حسابي» to the «الحساب» group of «حسابي»
   (`features/profiles/presentation/screens/profile_screen.dart:441`), as
   [2.5](#25-delete-the-account-احذف-حسابي) says: the user types `DELETE`, then
   `DELETE /v1/account` with `{op_id, confirm}`. Then, in this order: clear the tokens and the
   local data (what `signOut` does, without the server call), then
   `FirebaseAuth.instance.currentUser!.delete()`; on `requires-recent-login`, re-authenticate
   with `firebaseReauthenticate` (`firebase_id_token.dart:29-42`) and delete again. Clear the
   tokens first: after a refused refresh `SessionManager` exchanges again by itself
   (`session_manager.dart:149-152`), and an exchange after the deletion creates a new account.

### 0.4 What to change in core_domain

In priority order. Items 1 to 3 block sign-in and the profile list: do them first. Each item
has an id (D-xx) that section 10 uses, the place in the app, what the app does, what the server
does, and its severity.

**Sign-in and the profile list**

1. **D-01 Exchange body** (breaks). `core_domain/identity/data/auth_api.dart:18-22` sends
   `{id_token, app, app_version}`. The server takes exactly `{id_token, client_app}` and refuses
   unknown fields with 422 ([2.1](#21-exchange)).
2. **D-02 Client-app key** (breaks). `core_domain/platform/core_config.dart:21-24` gives
   `makhdoum`. The server knows `makhdoum-app`; anything else is 422 on `client_app`
   ([2.1](#21-exchange)). The same value goes into `X-Client-App` (`core_http.dart:151`), which
   the server ignores.
3. **D-04 Profile list** (breaks). `core_domain/identity/data/profiles_api.dart:21` reads
   `profiles`. The server answers `{items, next_cursor}` ([4.1](#41-the-profile-picker)), so the
   app sees no profile and always opens the joining flow.

**AuthApi and CoreHttp: every call**

4. **D-03 Sign-out** (degrades). `auth_api.dart:41-54` posts `{refresh_token}` without a bearer
   to `/v1/auth/logout` and swallows the 404. The server: `POST /v1/auth/sign-out` with the
   bearer and `{op_id, device_id}`, 204 ([2.4](#24-sign-out-تسجيل-الخروج)).
5. **D-07 App version header** (degrades). `core_http.dart:151-152` sends
   `X-Client-Version: 0.1.0+1` (`lib/platform/app_version.dart:5`). The server reads
   `X-App-Version` as `MAJOR.MINOR.PATCH`; without it `GET /v1/profiles` keeps features this
   version cannot show ([1](#1-environments), [4.2](#42-features-which-tabs-to-show)).
6. **D-52 Field errors** (degrades). `core_domain/platform/failures.dart:241-251` reads
   `details.fields` as a map. The server sends an array of `{field, problems}`
   ([3.1](#31-the-error-shape), [3.2](#32-codes-the-app-must-handle)). The join form loses its
   per-field messages.
7. **D-53 Waiting time** (degrades). `core_domain/platform/error_envelope.dart:87-92` reads
   `details.retry_after` or a `Retry-After` header, else waits 60 seconds
   (`failures.dart:253-258`). The server sends `details.retry_after_seconds` and no header
   ([3.2](#32-codes-the-app-must-handle)). The PIN lockout (up to a day, [4.7](#47-pin)) and the
   join limits show the wrong wait.
8. **D-56 One `op_id` per user action** (degrades). Writes outside the mark queue make a new
   `op_id` on every call (`profiles_api.dart:32`, `:41`, `:63`; `notifications_api.dart:58`,
   `:78`; `devices_api.dart:29`), so a retry after a timeout is a second action. The server
   wants one per user action, sent again on every retry ([3.3](#33-op_id-on-every-write)). The
   mark queue already does it (`offline_queue.dart:164-165`).
9. **D-21 Closed day** (cosmetic). `failures.dart:221-223` matches only the code
   `day_not_editable`. The server answers **409 `conflict`** ([6.2](#62-mark-an-item)). The
   queue drops the mark either way ([6.8](#68-offline-marks)); reload the day.
10. **D-51 Trace id** (cosmetic). `error_envelope.dart:68` reads `error.request_id`. The server
    puts `request_id` next to `error`, at the top ([3.1](#31-the-error-shape)). Log it in bug
    reports.
11. **D-54 Locked profile** (degrades). `failures.dart:229-231` turns 403 `profile_locked` into
    a plain `Forbidden`. The server means: show the PIN screen, `POST …/unlock`, retry
    ([4.7](#47-pin)).

**ProfilesApi and the profile model**

12. **D-05 Profile fields** (degrades). `core_domain/identity/domain/profile.dart:85-110` reads
    `link_state`, `person_ref`, `birth_date`, `gender`, `photo_url`, `full_name`,
    `school_year_label`, `cohort_name`, `church_name` and `servant_first_name`. A profile has
    none of them, and the app ignores `pin_protected` ([4.1](#41-the-profile-picker)). The
    account details come from `GET …/about` ([4.4](#44-the-account-screen-بياناتي)). Today the
    «بياناتي» rows (`profile_screen.dart:318-360`) stay empty, and «محاسبة النفس», shown only
    from `birth_date` (`shell.dart:378`, `exam_guide_screen.dart:83-86`), never shows.
13. **D-06 Feature keys** (degrades). `core_domain/features/domain/feature_key.dart:1-12` knows
    `notebook` and `supervision`. The server sends `notebook`, `library` and `leaderboard` (and
    `competitions`, no screen yet), never `supervision`
    ([4.2](#42-features-which-tabs-to-show)). Add `library` and `leaderboard`, and hide
    «المكتبة» and «الترتيب» without them; today they hide only when the call is unavailable
    (`shell.dart:440-443`, `journey_screen.dart:43`).
14. **D-08 Join form** (breaks). `profiles_api.dart:26-29` posts the form to
    `/v1/profiles/claim` with the body of `core_domain/identity/domain/claim_request.dart:72-89`.
    The server: `POST /v1/profiles/join` ([5.1](#51-a-profile-the-person-writes-the-join-form),
    [5.3](#53-joining-by-matching-no-form-or-a-parent-linking-a-child)). `gender` and
    `birth_date` keep their names; map the rest:

    | App field | Server field |
    | --- | --- |
    | `full_name` | `name` |
    | `relation` | `role` (`self` or `guardian`) |
    | `school_year {stage, grade}` | `study_year`, 1-18: primary 1-6, prep 7-9, secondary 10-12, university 13-18 |
    | `phone`, `phone_owner`, `phones[]` | `phone`, `father_phone`, `mother_phone` |
    | `twin_choice` | `choice`: one of the first names in `choices` |
    | `cohort_hint` | `invite`: the class link's token |
    | `sibling_token` | Not in the body: `POST /v1/profiles/suggestions/{id}/accept` |

15. **D-57 Join `op_id`** (breaks).
    `features/profiles/presentation/screens/link_claim_screen.dart:189` makes it from
    `DateTime.now().microsecondsSinceEpoch`. The server wants a UUID, else 422 on `op_id`
    ([3.3](#33-op_id-on-every-write)). Use `newRequestId()`
    (`core_domain/platform/request_id.dart:5`) once per submit.
16. **D-09 The code** (breaks). `profiles_api.dart:31-38` posts `{op_id, code}` to
    `/v1/profiles/join`. The server takes the code at `POST /v1/profiles/claim`
    ([5.6](#56-i-have-a-code-a-servants-own-notebook)). The two paths are swapped (items 14 and
    16).
17. **D-10 Join and claim answers** (breaks).
    `core_domain/identity/domain/link_outcome.dart:56-89` expects `twin_choice`, a `profile`
    object, `provisional`, `siblings` and `choices: [{token, first_name}]`. The join answers
    `{outcome, profile_id, request_id, choices}`: `outcome` is `linked`, `pending`, `not_found`
    or `which_one`, and `choices` a list of first names
    ([5.3](#53-joining-by-matching-no-form-or-a-parent-linking-a-child)). The claim answers
    `{profile_id, role}` with no `outcome` ([5.6](#56-i-have-a-code-a-servants-own-notebook));
    today it falls to `UnknownOutcome` and «حصلت مشكلة» (`link_join_screen.dart:82-86`). After
    either, reload `GET /v1/profiles` and open `profile_id`.
18. **D-11 Delete a profile** (breaks). `profiles_api.dart:40-47` sends
    `DELETE /v1/profiles/{p}`, which does not exist; `ProfilesCubit.delete`
    (`core_domain/identity/state/profiles_cubit.dart:128-129`) fails before it erases anything.
    The server: `DELETE …/data` with `{op_id, confirm}`, `confirm` being the first name
    ([4.9](#49-delete-a-profiles-data)), or, for a guardian who leaves,
    `DELETE …/links/{account_id}` ([5.7](#57-leaving-a-profile)).
19. **D-12 Followers** (breaks). `profiles_api.dart:49-55` parses a bare list, and
    `FollowerView` reads `first_name` (`core_domain/identity/domain/profiles_repository.dart:14-17`).
    The server: `{items: [{name, role, permissions, last_viewed_at}], next_cursor}`, with `role`
    `priest`, `service_leader` or `servant` ([4.6](#46-who-follows-me)). Add the first two to
    `followerLine` (`profile_screen.dart:15-19`).
20. **D-13 Change request** (breaks). `profiles_api.dart:57-69` posts `{op_id, field, note}` to
    `…/change-requests`, which does not exist. The server: `POST …/edit-requests` with
    `{op_id, changes, note}`, `changes` holding any of `name`, `birth_date`, `gender`,
    `study_year`, `phone`, `father_phone`, `mother_phone`
    ([9.2](#92-edit-requests-اطلب-تعديل-بياناتك)). The sheet «اطلب تعديل»
    (`profile_screen.dart:83`) takes free text: it needs a field per change.

**ProgramsApi**

21. **D-14 Program** (degrades). `ProgramCatalog.fromJson`
    (`core_domain/programs/domain/program_catalog.dart:36-46`, `:95-127`) reads
    `items[].label/max/order/icon`, `levels` as `[{level, name}]`, `parts_per_level` and
    `streak_milestones`. The server: `items[].key/type/target/core/reminder_time/calendar`,
    `levels {count, parts_per_level, days_per_part, names}`,
    `streak {counted_items, milestones}` and `tree` ([4.3](#43-the-program)). Level names come
    out empty (`skin_kit/nota/nota_pages.dart:310`).
22. **D-15 Item labels** (breaks). A label comes from the program's `label` (never sent) or the
    table in `skin_kit/nota/nota_content.dart:7-30`, which lacks `prayer_midnight`,
    `jesus_prayer`, `metanoia` and `fasting`. An item without a label is hidden
    (`nota_content.dart:34-47`, used at `nota_home.dart:251`, `nota_notebook.dart:46`,
    `nota_pages.dart:128`). The server sends 11 keys; labels live in the app
    ([4.3](#43-the-program)). Add the four labels, and map `prayer_midnight` in
    `features/agpeya/domain/core_hour_keys.dart:6-16` (it has `prayer_midnight1/2/3`), or the
    midnight hour can never be marked from the Agpeya.

**NotebookApi and the offline queue**

23. **D-16 Tree** (degrades). `TreeSnapshot.fromJson`
    (`core_domain/supervision/domain/person_summary.dart:35-53`) reads `thirst` as a string, and
    `fallen`, `leaves` and `next_fruit`. The server: `thirst {level, state, hours, since,
    dies_at}`, `shape`, `shape_part`, `shape_parts`, `endures_days`, `days_on_tree`,
    `next_stage_from`, `planted_on` ([7.3](#73-the-tree)). The thirst state and the countdown
    are lost on the day, progress and tree screens.
24. **D-17 Progress block** (degrades). `ProgressSnapshot`
    (`core_domain/notebook/domain/day_view.dart:12-51`) drops `longest_streak` and
    `streak_milestone`, which every day answer carries ([6.2](#62-mark-an-item),
    [7.1](#71-the-progress-block-home-screen)). The milestone celebration never fires.
    (`Progress.fromJson`, `core_domain/progress/domain/progress.dart:45-46`, also reads
    `complete_days_total` and `level_days_needed`, which never come.)
25. **D-20 Sacrament answer** (cosmetic). `core_domain/notebook/domain/sacrament.dart:28-36`
    reads `op_id`, which is not returned, and ignores `source`, `last_confession` and
    `last_communion` ([7.6](#76-confession-and-communion)).

**ProgressApi**

26. **D-18 Medals** (breaks). `core_domain/progress/data/progress_api.dart:39-49` reads a bare
    list. The server: `{earned, locked}` ([7.5](#75-medals)). «أوسمتي» shows none.
27. **D-19 Next medals** (degrades). `progress_api.dart:21-37` calls `GET …/medals/next`, which
    does not exist (hidden as `EndpointUnavailable`). The same data is `locked[].progress`
    `{value, goal}` in `GET …/medals` ([7.5](#75-medals)).

**LeaderboardApi**

28. **D-34 Points board** (breaks). `core_domain/progress/domain/leaderboard.dart:12-78` reads
    `members`, `first_name`, `total`, `me.gap_to_next`, `cohort_name` and `school_year_label`.
    The server: `items [{rank, name, points, me, parts}]`, `me {rank, points, of}`,
    `study_year`, `period`, `from`, `to`, `rules` ([9.3](#93-points-board-النقط-والترتيب)). The
    board is empty.

**LibraryApi**

29. **D-31 Shelf** (breaks). `core_domain/library/data/library_api.dart:12` reads `books`. The
    server: `items` ([9.1](#91-library-المكتبة)). The shelf is empty.
30. **D-32 Book** (breaks). `core_domain/library/domain/library_book.dart:21-39` reads
    `open_url`, `read_pages`, `servant_note` and `cover`. The server: `drive_url` (and
    `drive_file_id`), `page`, `note`, no cover, plus `fresh`, `opened` and `finished`
    ([9.1](#91-library-المكتبة)). A book has nothing to open.
31. **D-33 Reading** (breaks). `library_api.dart:20-30` posts `{op_id, read_pages}` to
    `…/library/{book}/progress`, which does not exist, and nothing calls it. The server:
    `POST …/library/{book_id}/reading` with `{op_id, page, finished}`, all but `op_id`
    optional ([9.1](#91-library-المكتبة)). Call it when a book is opened.

**NotificationsApi**

32. **D-24 Inbox item** (breaks). `core_domain/notifications/domain/inbox_item.dart:24-46` reads
    `code`, `params` and a boolean `read`. The server: `kind`, `data` and `read_at`
    ([8.3](#83-the-inbox-and-the-bell)). Every item looks unread and none opens by kind.
33. **D-25 Bell counter** (degrades). `core_domain/notifications/domain/inbox_page.dart:16-34`
    ignores `unread_count`; the bell looks at the loaded page (`inbox_state.dart:27`). The
    counter is `unread_count` ([8.3](#83-the-inbox-and-the-bell)).
34. **D-26 Mark read** (breaks). `notifications_api.dart:71-83` posts `{op_id, up_to}` to
    `…/inbox/read` when the inbox opens (`inbox_screen.dart:22`); the route does not exist. The
    server marks one at a time: `POST …/inbox/{item_id}/read` with `{op_id}`, when the item is
    opened. There is no "mark all read" ([8.3](#83-the-inbox-and-the-bell)).
35. **D-27 Read preferences** (degrades).
    `core_domain/notifications/domain/notification_prefs.dart:102-147` expects a map of `hour_*`
    settings. The server: `{items: [{kind, enabled, time}]}`
    ([8.4](#84-notification-preferences)). The app always shows its defaults.
36. **D-28 Save preferences** (breaks). `notifications_api.dart:53-69` sends the `hour_*` map
    (`notification_prefs.dart:149-167`), which is 422. The server:
    `{op_id, items: [{kind, enabled, time}]}` ([8.4](#84-notification-preferences)); the hour
    of each prayer goes to `PUT …/item-reminders` ([8.5](#85-item-reminders)).

**DevicesApi**

37. **D-29 Register** (breaks). `core_domain/notifications/data/devices_api.dart:28-33` sends
    `{op_id, token, platform, app}` and drops the answer. The server:
    `{op_id, push_token, platform}`; keep the answer's `id` as `device_id`
    ([8.1](#81-register-the-device)).
38. **D-30 Unregister** (breaks). `devices_api.dart:44-47` deletes `/v1/devices/{FCM token}`.
    The server takes the `id` from the register answer: `DELETE /v1/devices/{device_id}`
    ([8.1](#81-register-the-device)). On sign-out, `device_id` in `POST /v1/auth/sign-out` does
    the same.

**RuleApi**

39. **D-22 Rule** (breaks). `RuleView.fromJson`
    (`core_domain/supervision/domain/rule_view.dart:46-65`) expects `weekdays` as a map and a
    `profile_id`. The server: `weekdays: [{weekday, items: [{key, type, target, core}]}]`,
    `source`, `set_by`, `effective_date`, `upcoming`
    ([6.7](#67-the-rule-screen-and-the-upcoming-rule)). No screen reads it yet.

**Operations the app never calls yet**

| Operation | Section | Where it plugs in |
| --- | --- | --- |
| `POST /v1/devices`, also on FCM `onTokenRefresh` | [8.1](#81-register-the-device) | `PushAdapter` (`lib/platform/push.dart:7`) is never built. Start it after sign-in (0.3, step 4) once items 37 and 38 are done |
| `POST /v1/auth/sign-out` | [2.4](#24-sign-out-تسجيل-الخروج) | Item 4 |
| `DELETE /v1/account` | [2.5](#25-delete-the-account-احذف-حسابي) | «حسابي» (0.3, step 8) |
| `DELETE /v1/devices/{device_id}` | [8.1](#81-register-the-device) | Optional: the sign-out already sends `device_id` |
| `GET /v1/profiles/join-requests` | [5.4](#54-the-accounts-requests) | The app keeps waiting requests on the phone only (`ProfilesCubit.addPendingLink`, `linking_cubit.dart:125-129`) |
| `GET /v1/profiles/suggestions`, `POST /v1/profiles/suggestions/{id}/accept` | [5.5](#55-sibling-suggestions-ده-كمان-ابنك) | The join form expects siblings inside the answer (`link_outcome.dart:64-66`) and sends a claim for them (`linking_cubit.dart:82-93`) |
| The class link's `invite` | [5.0](#50-the-class-link) | `LinkClaimScreen.cohortHint` (`link_claim_screen.dart:17`) is never passed (`profile_gate.dart:104-113`): no deep link opens the join form. «انضمام بكود» takes «لينك أو كود», but its pattern (`link_join_screen.dart:45`) refuses an invite token (`<payload>.<signature>`). The class link belongs to the join form; only the short code goes to the claim |
| `PUT /v1/profiles/{p}/pin`, `POST /v1/profiles/{p}/unlock` | [4.7](#47-pin) | The PIN is local only: set at `profile_screen.dart:180`, checked by `PinGate` (`pin_gate.dart:52`, `:99`); the lock icon comes from the local PIN (`profile_gate.dart:47`), not `pin_protected`. A local PIN does not lock the profile on the server, and a PIN set from another phone answers 403 `profile_locked` (item 11) |
| `GET /v1/profiles/{p}/about` | [4.4](#44-the-account-screen-بياناتي) | «بياناتي» (item 12) |
| `GET` / `PUT …/facts`; `GET` / `PUT` / `DELETE …/photo` | [4.5](#45-what-the-person-sets-deacon-married-photo) | «بياناتي» |
| `GET …/edit-requests`, `POST …/edit-requests/{request_id}/withdraw` | [9.2](#92-edit-requests-اطلب-تعديل-بياناتك) | After item 20 |
| `DELETE /v1/profiles/{p}/links/{account_id}` | [5.7](#57-leaving-a-profile) | «امسح البروفايل» offers only the deletion |
| `GET /v1/profiles/{p}/days?from=&to=` | [6.9](#69-the-week-strip-and-the-day-map) | The week strip colours its days from cached days only (`nota_notebook.dart:183-202`) |
| `GET /v1/profiles/{p}/rule` | [6.7](#67-the-rule-screen-and-the-upcoming-rule) | `RuleCubit` (`core_domain/supervision/state/rule_cubit.dart:50`) is never built; after item 39 |
| `POST /v1/profiles/{p}/sacraments` | [7.6](#76-confession-and-communion) | `DayCubit.recordSacrament` (`core_domain/notebook/state/day_cubit.dart:179`) is never called |
| `POST …/inbox/{item_id}/read` | [8.3](#83-the-inbox-and-the-bell) | Item 34 |
| `PUT …/notification-prefs`; `GET` / `PUT …/item-reminders` | [8.4](#84-notification-preferences), [8.5](#85-item-reminders) | `PrefsCubit` is created (`lib/app.dart:93-95`) but no screen shows it. Do not wire `ReminderSync` (`lib/platform/reminder_sync.dart:24`): it schedules local notifications, and every reminder is a push from the server ([section 8](#8-notifications)) |
| `POST …/library/{book_id}/reading` | [9.1](#91-library-المكتبة) | Item 31 |
| `POST /v1/dev/profiles` | [1](#test-profiles-local-and-staging) | Optional, debug builds only |

**Calls to routes that do not exist**

| App call | Where | Instead |
| --- | --- | --- |
| `POST /v1/auth/logout` | `auth_api.dart:45` | `POST /v1/auth/sign-out` (item 4) |
| `DELETE /v1/profiles/{p}` | `profiles_api.dart:43` | `DELETE …/data` or `DELETE …/links/{account_id}` (item 18) |
| `POST /v1/profiles/{p}/change-requests` | `profiles_api.dart:65` | `POST …/edit-requests` (item 20) |
| `GET /v1/profiles/{p}/medals/next` | `progress_api.dart:23` | `locked[].progress` of `GET …/medals` (item 27) |
| `POST /v1/profiles/{p}/inbox/read` | `notifications_api.dart:76` | `POST …/inbox/{item_id}/read` (item 34) |
| `POST /v1/profiles/{p}/library/{b}/progress` | `library_api.dart:27` | `POST …/library/{book_id}/reading` (item 31) |
| `PUT /v1/profiles/{p}/rule` | `rule_api.dart:31` | None: the person cannot edit the rule ([6.7](#67-the-rule-screen-and-the-upcoming-rule)). Remove it |
| `GET /v1/cohorts/{c}/leaderboard` | `leaderboard_api.dart:26` | None in this app (supervision). Remove it |
| `GET /v1/cohorts/{c}/change-requests`, `POST /v1/change-requests/{id}/approve` and `/reject`, `POST /v1/people/{ref}/encouragements`, `GET` and `POST /v1/cohorts/{c}/library`, `DELETE /v1/cohorts/{c}/library/{b}` | `supervision_api.dart:111`, `:127`, `:136`, `:157`, `:177`, `:193` | None in this app: `SupervisionApi` is Church Admin's |

Two more exist but are misused: `DELETE /v1/devices/{deviceId}` gets the FCM token (item 38),
and `/v1/profiles/claim` and `/v1/profiles/join` are swapped (items 14 and 16).

### 0.5 The mock server

`core_domain/testing/fake_core_server.dart`, with its data in `mock_scenarios.dart`, answers in
`USE_MOCK_API` mode. It encodes the contract proposed before the server existed
(`docs/api/openapi.yaml` in the makhdoum repo, numbered E-xx), not the real one:
`{"profiles": …}` (`fake_core_server.dart:315-319`), `/v1/auth/logout` (`:215`), the join form
on `/v1/profiles/claim` (`:323`), `DELETE /v1/profiles/{p}` (`:382-397`), `…/change-requests`
(`:418-419`), `…/inbox/read` (`:884`), and 401 `invalid_grant` on a refused refresh
(`:195-200`; the server's code is `unauthenticated`). So a green mock run hides every
difference in section 0.4.

Update it to the real contract as you work through section 0.4. The answers to copy are the
recorded examples in `makhdoum-app.postman_collection.json`: they come from the server's
end-to-end tests, so their paths, bodies, status codes and error codes are what staging returns,
refusals included. Add the routes the app starts to call (devices, sign-out, account, about,
facts, photo, edit requests, join requests, suggestions, PIN and unlock, the day range, item
reminders, book reading). Until it is done, test against staging, not the mock.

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

Only the profiles the account opens as a **guardian** bring suggestions. A person's own account
(`role: "self"`) is offered nobody (owner, 3 December 2026): with only self links the list is
empty, and accepting any id is **404 `not_found`**. An account that is a guardian of one child and
`self` of another is offered the child's siblings only. Show the card only after a guardian link.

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
it is); the body is the Arabic text. On Android pushes are grouped per profile and go to the
channel `default` (create it with that id; its settings decide the sound). On iPhone every push
carries `aps.sound: "default"`, so it plays the default sound, and is grouped per profile
(`thread-id`).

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
| `encouragement` | A servant encouraged the person (signed with his name) | — | `servant_name` (the servant's name; was `from` until 3 December 2026, which FCM reserves) | Inbox |
| `link` | The profile was linked to an account (a join approved, a second parent) | — | — | The profile |
| `library` | The priest added a book and chose to notify | — | `book_id` | Library |
| `edit_request` | The servant decided an edit request | — | `request_id`, `state` (`approved` / `rejected`) | Edit requests |

Handle a kind you do not know by opening the inbox. A kind whose feature is off for the
profile is not sent (`library` needs the library; `link` and `edit_request` are always sent; the
rest need the notebook). A profile that no account opens yet gets no notifications, so a
guardian who links later does not find old reminders.

No `data` key is one FCM reserves (`from`, `message_type`, or a key starting with `google` or
`gcm`): FCM refuses the whole push with one of them. A device is forgotten only when FCM says its
token is unknown or malformed, never when FCM refuses the message itself.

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

`{p}` is the active `profile_id`; "today" is the Cairo date. The rows follow the existing app
(commit `8ed0d2a`); file names are those of section 0, and "item N" is the list in
[section 0.4](#04-what-to-change-in-core_domain).

### 10.1 Skins

| `stage` (from `GET /v1/profiles`) | Skin | Package |
| --- | --- | --- |
| `primary` | `primarySkin` | `skin_primary` |
| `prep` | `prepSkin` | `skin_prep` |
| `secondary` | `secondarySkin` | `skin_secondary` |
| `university` | `universitySkin` | `skin_university` |
| `servant` | `servantSkin` | `skin_servant` |
| null or unknown | `universitySkin` | The fallback |

- The map is `lib/core/skins.dart:25-31`, applied to the profile's `stage` at
  `lib/app.dart:274`. The program's `skin` field is not read.
- **All five skins share the skin_kit screens.** Each skin's home, notebook, tree, levels and
  medals (`packages/skin_<stage>/lib/src/<stage>_skin.dart:35-47`) wrap the same views of
  `skin_kit/nota/`: `NotaHomeView`, `NotaNotebookView`, `NotaTreeView`, `NotaLevelsView`,
  `NotaMedalsView`. The other screens live in `features/`. A fix works for every stage.
- Every profile, a servant's too, opens the learner `Shell` (`shell.dart:39`) with the tabs
  «الرئيسية», «النوتة» (only with `notebook`), «الصلاة», «رحلتي» and «حسابي»
  (`shell.dart:380-517`). `ServantShell` stays closed (section 0.1).

### 10.2 Screens

The state is one of: **works as built**; **fix D-xx (item N)**; **not wired yet** (the call is
missing); **local content, no API**.

**Entry and gates**

| Screen (as the UI shows it) | Widget | Cubit / repository | Calls | State today | Notes |
| --- | --- | --- | --- | --- | --- |
| «أهلاً بيك» (sign-in) | `SignInScreen` (`sign_in_screen.dart:13`) | `SessionCubit.signedIn` | Firebase sign-in; `POST /v1/auth/exchange`; `POST /v1/devices` | Fix D-01, D-02 (items 1, 2); the device is not wired yet | `client_app: "makhdoum-app"`. Keep `account_id` and `device_id` |
| App start: «مفيش نت، جرّب تاني», «محتاجين تدخل تاني» | `SessionGate` (`session_gate.dart:11`) | `SessionCubit.restore`, `SessionManager` | Read stored tokens; `POST /v1/auth/refresh`; `GET /v1/profiles` | Works as built; the list needs D-04 (item 3) | 401 `token_expired`: refresh; refresh fails: sign-in screen. «حسابك لسه بيتجهز» (`:40`) is Church Admin's `user_not_provisioned`: this app never gets it |
| «حصلت مشكلة، جرّب تاني بعد شوية» (start-up error) | `StartupErrorApp` (`startup_error_app.dart:7`) | — | — | Local content, no API | Shown when start-up fails, for example a release build without `CORE_API_BASE_URL` |
| «وضع تجريبي — مفيش بيانات حقيقية» (debug builds) | `ScenarioPickerScreen` (`scenario_picker_screen.dart:9`) | `SessionCubit.signedIn` | `FakeCoreServer` only | Local content, no API | Mock mode only (section 0.5) |
| «مين هيستخدم التطبيق؟» (profile picker) | `ProfilePickerScreen` (`profile_picker_screen.dart:8`), from `profile_gate.dart:169` | `ProfilesCubit.refresh` → `ProfilesApi.load` | `GET /v1/profiles` (with `X-App-Version`) | Fix D-04, D-07, D-05, D-06 (items 3, 5, 12, 13) | One profile: open it; several: show the picker and remember the choice (as built, `profile_gate.dart:164-179`). Lock icon from `pin_protected` (today the local PIN, `:171`); tabs from `features`. Reload after any join, claim, unlink, data deletion, and on `forbidden` or `feature_disabled` |
| «مين هيستخدم التطبيق؟» (add a profile: «أنا», «ابني أو بنتي», «معايا كود من الخادم») | `AddProfileChoiceScreen` (`add_profile_choice_screen.dart:6`) | — | — (opens the next two rows) | Works as built | With no profile yet, check `GET /v1/profiles/join-requests` first (not wired yet, [5.4](#54-the-accounts-requests)) |
| «انضم لفصلك» (join form; sheet «مين فيهم؟»; «ضيف … كمان؟») | `LinkClaimScreen` (`link_claim_screen.dart:14`) | `LinkingCubit.submit`, `chooseTwin`, `addSibling` → `ProfilesApi.claim` | `POST /v1/profiles/join` with `invite`, `gender`, `study_year`; `GET /v1/profiles/suggestions`; `POST …/suggestions/{id}/accept` | Fix D-08, D-57, D-10 (items 14, 15, 17); suggestions not wired yet | 422 per field; `linked`: reload profiles and open `profile_id`. Without a class link (matching): switch on `outcome`; twins: send `choice` with a new `op_id`; the person's own profile sends `role: "self"`. Suggestions: first names only |
| «انضمام بكود» ("I have a code") | `LinkJoinScreen` (`link_join_screen.dart:8`) | `LinkingCubit.join` → `ProfilesApi.join` | `POST /v1/profiles/claim` | Fix D-09, D-10 (items 16, 17) | 422: wrong, used or expired code. Then reload profiles: the profile has `stage: "servant"`. Only the short code goes here, never a class link |
| «الرقم السري للبروفايل» (PIN) | `PinGate` (`pin_gate.dart:9`) | Local `PinService` | `POST /v1/profiles/{p}/unlock` | Not wired yet (item 11) | On any 403 `profile_locked`; 30 minutes; 429 countdown from `details.retry_after_seconds` |

**The learner shell**

| Screen (as the UI shows it) | Widget | Cubit / repository | Calls | State today | Notes |
| --- | --- | --- | --- | --- | --- |
| «صباح الخير يا …» / «مساء الخير يا …» (tab «الرئيسية»; bell «الإشعارات») | `NotaHomeView` (`nota_home.dart:24`) in each skin's home | `DayCubit`, `ProgressCubit`, `ProgramCubit`, `InboxCubit` (`nota_home.dart:45-48`) | `GET /v1/profiles/{p}/days/{today}`; `POST …/days/{today}/marks`; `GET …/progress`; `GET /v1/programs/{program_id}` (ETag); `GET …/inbox` | Fix D-14, D-15, D-16, D-17, D-25 (items 21-24, 33) | Draw only from the answer; celebrate `streak_milestone`. Reload on foreground and after midnight Cairo. The bell counter is `unread_count`. The program's ETag and 304 work as built |
| «النوتة» (tab; the week strip) | `NotaNotebookView` (`nota_notebook.dart:27`) | `DayCubit` (`goTo`, `mark`), `ProgressCubit`, `ProgramCubit`, `NotebookRepository.cachedDay` | `GET …/days/{day}`; `POST …/days/{day}/marks`; `GET …/days?from=&to=` | Fix D-15, D-16, D-17 (items 22-24); the week strip is not wired yet | `editable` decides if the day can be marked. Yesterday is open all of today; then 409. Week strip: one range call (93 days at most); `complete` and `marked` give the dots |
| «الصلاة» (tab) | `PrayScreen` (`pray_screen.dart:11`) | `DayCubit` (`shell.dart:424`), `LibraryCubit` (`shell.dart:439`) | `GET …/library` (the book count) | Local content, no API; the count needs D-31 (item 29) | A day item has no `meta`, so «النهارده: …» and today's passages (`shell.dart:252`, `:428`) never show |
| «الأجبية» (the hours) | `AgpeyaHoursScreen` (`pray_screen.dart:193`) | — | — | Local content, no API | |
| «صلاة باكر» … «صلاة النوم» (an hour) | `HourPrayerScreen` (`hour_prayer_screen.dart:13`), and the reader `AgpeyaReaderScreen` (`agpeya_reader_screen.dart:37`, sheets «فهرس الصلاة» and «شكل القراءة») | `DayCubit.mark` (`shell.dart:242-245`) | `POST …/days/{today}/marks` | Works as built; midnight: fix D-15 (item 22) | The text is local. "Prayed" marks the item at its `target`, only when today's rule holds it |
| «{السفر} {الإصحاح}» (the Bible; sheets «اختر السفر», «اختر الإصحاح») | `BibleReaderScreen` (`bible_reader_screen.dart:15`) | `DayCubit.mark('bible', …)` (`shell.dart:275-284`) | `POST …/days/{today}/marks` | Works as built | The text is local. A chapter read sends the day's new total, at most `target` |
| «السنكسار» | `SynaxariumScreen` (`synaxarium_screen.dart:10`) | `BundledSynaxariumSource` (`lib/app.dart:216`) | — | Local content, no API | |
| «صلاة النوم» (night prayer) | `NightPrayerScreen` (`night_prayer_screen.dart:11`) | — | — | Local content, no API | |
| «مواعيد الأصوام» | `FastsScreen` (`fasts_screen.dart:9`) | — | — | Local content, no API | The fast-day pushes come from the server ([9.4](#94-fasting-reminders)) |
| «المكتبة» (and a book) | `LibraryScreen` (`library_screen.dart:12`) | `LibraryCubit.load` (`library_cubit.dart:42`) → `LibraryApi` | `GET /v1/profiles/{p}/library`; open `drive_url`; `POST …/library/{book_id}/reading` | Fix D-31, D-32, D-33, D-06 (items 29-31, 13) | Only with feature `library`. `fresh`: «جديد». The first reading call marks the book opened |
| «الإشعارات» (inbox) | `InboxScreen` (`inbox_screen.dart:8`) | `InboxCubit` (`inbox_cubit.dart:54`, `:77`, `:98`) | `GET …/inbox?cursor=`; `POST …/inbox/{item_id}/read` | Fix D-24, D-25, D-26 (items 32-34) | The counter is `unread_count`. Send back only a `next_cursor` the server gave. Mark one read when it is opened; there is no "mark all read" |
| «رحلتي» (tab) | `JourneyScreen` (`journey_screen.dart:12`) | `ProgressCubit`, `MedalsCubit`, `ProgramCubit`, `LeaderboardCubit` | `GET …/progress`; `GET …/medals`; `GET /v1/programs/{program_id}`; `GET …/leaderboard` | Fix D-14, D-16, D-18, D-34 (items 21, 23, 26, 28) | The board entry only with feature `leaderboard` (item 13) |
| «شجرتي» | `NotaTreeView` (`nota_pages.dart:46`) | `ProgressCubit`, `DayCubit`, `ProgramCubit` | `GET …/progress`; `GET …/days/{today}`; the program's `tree.stages` | Fix D-16 (item 23) | Draw from the answer; never advance it on the phone. Read it again after a mark, on foreground and after midnight Cairo |
| «مستوايا» | `NotaLevelsView` (`nota_pages.dart:271`) | `ProgressCubit`, `ProgramCubit` | `GET …/progress`; the program's `levels.names` | Fix D-14 (item 21) | «٤٧ من ١٢٠» from `complete_days` and `days_needed`. The level and the part move at midnight |
| «أوسمتي» (and the medal sheet) | `NotaMedalsView` (`nota_pages.dart:423`); `showMedalDetail` (`medal_widgets.dart:280`) | `MedalsCubit`, `NextMedalsCubit` | `GET /v1/profiles/{p}/medals` | Fix D-18, D-19 (items 26, 27) | Refresh on open; names and art by `key`; skip a key you do not know |
| «الترتيب» (sheet «إزاي بنحسب النقط؟») | `LeaderboardScreen` (`leaderboard_screen.dart:10`) | `LeaderboardCubit` → `LeaderboardApi.forProfile` | `GET /v1/profiles/{p}/leaderboard?period=year` or `month` | Fix D-34, D-06 (items 28, 13) | Only with feature `leaderboard` (never on a `servant` profile). «إزاي بنحسب النقط؟» from `rules`. `study_year` null: no board |

**The account tab «حسابي»** (`ProfileScreen`, `profile_screen.dart:21`)

| Screen (as the UI shows it) | Widget | Cubit / repository | Calls | State today | Notes |
| --- | --- | --- | --- | --- | --- |
| The header and «بياناتي» | `ProfileScreen` (`profile_screen.dart:318-360`) | The `Profile` from the list | `GET /v1/profiles/{p}/about`; `GET …/photo` (with the session) | Not wired yet (D-05, item 12) | Null fields: show what is there. `servants` is «خادمك». Read-only: changes go through «اطلب تعديل بياناتك» |
| «اطلب تعديل بياناتك» (sheet «اطلب تعديل») | `ProfileScreen` (`profile_screen.dart:83`, `:360`) | `ProfilesRepository.requestChange` (`:96`) | `POST /v1/profiles/{p}/edit-requests`; `GET …/edit-requests`; `POST …/edit-requests/{request_id}/withdraw` | Fix D-13 (item 20); the list and withdraw are not wired yet | One waiting at a time (409). The decision arrives as an `edit_request` notification |
| «مين بيتابعني» | `ProfileScreen` (`profile_screen.dart:368`) | `ProfilesRepository.followers` (`:66`) | `GET /v1/profiles/{p}/followers` | Fix D-12 (item 19) | Followers see progress only |
| «الشكل» (night mode, font size, church colours) | `ProfileScreen` (`profile_screen.dart:384`) | `AppearanceCubit` | — | Local content, no API | |
| «قفل البروفايل برقم سري» (sheet) | `ProfileScreen` (`profile_screen.dart:139`, `:445`) | Local `PinManager` (`:180`, `:199`) | `PUT /v1/profiles/{p}/pin` | Not wired yet | `pin: null` removes it. The server takes 4 to 6 digits; the sheet asks for 4 |
| «بدّل البروفايل» (sheet) | `ProfileScreen` (`profile_screen.dart:451`, `:501`) | `ProfilesCubit.activate` (`:540`) | — (the list of `GET /v1/profiles`) | Works as built | Switching profile reloads everything. The lock comes from the local PIN (`:504`); use `pin_protected` |
| «خروج» (sheet «تخرج من الحساب؟») | `ProfileScreen` (`profile_screen.dart:240`, `:455`) | `SessionCubit.signOut`, through `lib/app.dart:363-373` | `POST /v1/auth/sign-out` (`device_id`); Firebase sign-out | Fix D-03 (item 4) | Clear tokens, queue and cache (as built, `session_cubit.dart:99-113`). Keep the warning about unsent marks (`profile_screen.dart:227`) |
| «امسح البروفايل» (sheet) | `ProfileScreen` (`profile_screen.dart:262`, `:459`) | `ProfilesCubit.delete` (`:274`) → `ProfilesApi.delete` | `DELETE /v1/profiles/{p}/data` (`confirm`: the first name) | Fix D-11 (item 18) | Show what goes, then ask for the first name. For every account; reload profiles |
| «خزنتي» (tabs «ملاحظاتي», «المراجعة اليومية») | `VaultScreen` (`vault_screen.dart:14`) | `VaultCubit` over `SecureVault` (`lib/app.dart:321-330`) | — | Local content, no API | The person's writings stay on the phone; no endpoint takes them |
| «اشكر» / «راجع نفسك» / «جهادي» (daily review) | `DailyReview` (`daily_review.dart:54`) | `VaultCubit` | — | Local content, no API | |
| «محاسبة النفس» | `ExamGuideScreen` (`exam_guide_screen.dart:96`) | `VaultCubit` | — | Local content, no API | Its entry shows only for an adult by `birth_date` (`shell.dart:378`, `:507`), which no profile carries: decide it another way (item 12) |

### 10.3 Work without a screen

| What | Calls | State today | Notes |
| --- | --- | --- | --- |
| Back online | Replay the mark queue in order with the original `op_id`s | Works as built (`offline_queue.dart`) | 409: drop the mark, reload the day |
| FCM token refresh | `POST /v1/devices` | Not wired yet (`PushAdapter`, item 37) | Same `id` for the same token |
| Push tap | Switch to `data.profile_id`; `POST …/inbox/{data.inbox_item_id}/read`; open by `data.kind` | Not wired yet (`PushAdapter`) | [Section 8.2](#82-the-push-payload) |

### 10.4 Screens the design still needs

The guide documents these, and the app has no screen for them yet:

- **Opened from a class link or QR:** keep the `invite` token and open «انضم لفصلك»
  ([5.0](#50-the-class-link)).
- **Waiting for your servant:** `GET /v1/profiles/join-requests`
  ([5.4](#54-the-accounts-requests)). Refresh on a `link` push or on pull.
- **Rule «قانوني»:** `GET /v1/profiles/{p}/rule`
  ([6.7](#67-the-rule-screen-and-the-upcoming-rule)). Read-only; show `upcoming`.
- **Confession and communion:** `POST /v1/profiles/{p}/sacraments`
  ([7.6](#76-confession-and-communion)). Communion: the last 90 days; confession: today.
- **Deacon, married and the photo**, inside «بياناتي»: `PUT /v1/profiles/{p}/facts` (absent
  keeps, null clears); `PUT …/photo?op_id=` (the raw image, 300 KB at most: shrink it first) and
  `DELETE …/photo` ([4.5](#45-what-the-person-sets-deacon-married-photo)).
- **My edit requests**, with "withdraw": `GET …/edit-requests`,
  `POST …/edit-requests/{request_id}/withdraw` ([9.2](#92-edit-requests-اطلب-تعديل-بياناتك)).
- **Notification settings:** `GET` / `PUT /v1/profiles/{p}/notification-prefs`
  ([8.4](#84-notification-preferences)). Hours are `HH:00` Cairo.
- **Prayer reminders:** `GET` / `PUT /v1/profiles/{p}/item-reminders`
  ([8.5](#85-item-reminders)). `time: null` goes back to the stage's time.
- **Leave this profile** (a guardian): `DELETE /v1/profiles/{p}/links/{account_id}`
  ([5.7](#57-leaving-a-profile)). 409 on the last link.
- **Delete my account «احذف حسابي»:** `DELETE /v1/account` with `confirm: "DELETE"`, then delete
  the Firebase user ([2.5](#25-delete-the-account-احذف-حسابي), section 0.3 step 8). Final.
