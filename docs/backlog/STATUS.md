# Status

The memory of the build. `/build` reads this first and updates it after every story.
States: `todo`, `done`, `blocked`, `dropped`. A blocked story says what it waits for; a dropped one says who dropped it and why.

## Waiting for the owner

Nothing here stops the build; these stories are skipped until the item arrives.

| Item | Needed by | State |
| --- | --- | --- |
| E3traf source in `docs/reference/e3traf/` | Not available (owner, 26 Nov 2026). The assumed rules are the owner's: complete day, streak, late marks, rule setters, tree, levels, medals, reminder times confirmed in `docs/assumptions.md` | settled |
| Staging server, its secrets file and `RELEASE_STAGING_SSH` (`core-infra` I-01 to I-04) | The first real release (S-009); running S-077 | missing |
| Firebase projects for staging and production (the owner creates both, with Google and Apple sign-in) | Their project ids in `client_app`; the makhdoum service account in `fcm_service_account_json` of the secrets file (S-011, S-039) | owner creating |
| `coreEvents` function and the Integration API calls on Church Admin's side (built by our team) | Real delivery in S-059 to S-061; guides in `docs/church-admin-sync.md` and `docs/church-admin-events.md` | our team to build |

## Needs a human read

Pull requests that touched `src/platform`, authentication or an RLS policy. They are merged
when green; they are listed here so a person reads them afterwards.

| PR | Story | Why |
| --- | --- | --- |
| local | S-106 | Authentication: password sign-in, scrypt hashes, invites, lockout; ADMIN_ACCESS now system admins; the exchange refuses core-admin; access_log.reader_profile_id nullable |
| local (design 1.6) | S-080 | Written join: profile_contact (numbers kept as written, RLS), new profiles with person_ref core:…, servant reach checked by the request's cohort |
| local (design 1.5) | tree rules | The owner's tree (27 Nov 2026): progress keeps tree_stage_days; thirst worked out at each read from the instant; programs v5; medal conditions moved |
| local (design 1.4) | S-009 | Release path: scripts/release.sh, core-infra compose/release/release.sh (migrations, switch, health, rollback) |
| local (design 1.3) | item reminders | Item reminders by push (design 13, 26 Nov 2026): an hourly job across every profile of each church in system mode; ports OPEN_ITEMS and NOTIFICATION_TEXTS.reminderTimes |
| local (design 1.2) | conformance | One service per module, ports CHURCH_SETTINGS, NOTEBOOK_STATS, NOTIFICATION_TEXTS; src layout check |
| local (S-001) | S-001 | Adds src/platform (config, database client, health) |
| local (S-003) | S-003 | First RLS policies, runtime role check, system mode setting |
| local (S-040) | S-040 | RLS policies on inbox_item and notification_pref |
| local (S-038) | S-038 | Guard: PIN lock on every profile route; new error code profile_locked |
| local (S-024) | S-024 | RLS policy on sacrament_event |
| local (S-022) | S-022 | RLS policy on medal_award; outbox handlers run in system mode |
| local (S-021) | S-021 | Nightly close runs in system mode across every profile of each church |
| local (S-017) | S-017 | RLS policy on rule_version |
| local (S-016) | S-016 | RLS policy on progress; row lock on progress during a mark |
| local (S-015) | S-015 | RLS policy on mark_event; row lock on day_log during a mark |
| local (S-014) | S-014 | RLS policy on day_log (spiritual data, one profile only) |
| local (S-013) | S-013 | RLS policies on enrollment (isolation and account read) |
| local (S-012) | S-012 | RLS policy: an account reads its linked profiles; profile check in the global guard |
| local (S-011) | S-011 | Authentication: Firebase token exchange and rate limits |
| local (S-010) | S-010 | Authentication: access tokens, refresh rotation, global guard |
| local (S-007) | S-007 | Outbox worker runs handlers in system mode (app.system) per tenant |
| local (S-004) | S-004 | Per-request transaction, SET LOCAL scope, SystemWork: the isolation the design rests on |

## Stories

| Story | State | PR | Note |
| --- | --- | --- | --- |
| S-001 | done | local | Image built for linux/amd64 and run on Docker on 26 Nov 2026 (628 MB): migrations inside it, /health with its version. prisma CLI moved to dependencies so migrations run inside the image |
| S-002 | done | local | boundaries.config.json mirrors section 5; checker unit-tested (12 cases) |
| S-003 | done | local | Migration diffed against schema.prisma with no drift; core_app owns nothing |
| S-004 | done | local | RLS proven on one pooled connection; read by a human before relying on it |
| S-005 | done | local | Redaction covered by unit test; Sentry wired, inactive without SENTRY_DSN |
| S-006 | done | local | The checks run locally as `npm run ci` (design 1.4: no hosted CI) |
| S-007 | done | local | SKIP LOCKED proven with two concurrent drains; retry and final failure covered |
| S-008 | done | local | Advisory lock proven with two instances; sample job daily-check at 03:00 Cairo |
| S-009 | done | local | Local CI and release (design 1.4, 26 Nov 2026): `npm run ci`, `npm run release`, docs/release.md; image and server deploy proven on real Docker (26 Nov), SSH to a real server waits for staging. Branch protection waits for the push |
| S-010 | done | local | Needs AUTH_TOKEN_SECRET on each server and the real Firebase project ids in client_app |
| S-011 | done | local | Tested against the real Auth Emulator; real projects need the Firebase project ids in client_app |
| S-012 | done | local | Stage and program appear once S-013 registers its facet |
| S-013 | done | local | Seeded program values are assumed (assumptions 24-29), not E3traf's |
| S-014 | done | local | Progress streak and complete days come with S-016 |
| S-015 | done | local | Concurrent duplicate op_id and full rollback covered by tests |
| S-016 | done | local | Streak rules assumed from section 8 (assumptions 34-37); swap for E3traf's when the source arrives |
| S-017 | done | local | Writing a rule over HTTP comes with S-062 (permissions) |
| S-018 | done | local | Cases assumed from section 8 (assumption 41); compare with E3traf in S-026 |
| S-019 | done | local | Tree rules assumed (assumptions 42-44); end-of-day thirst and death apply from S-021 |
| S-020 | done | local | Promotion runs from the nightly close (S-021); assumptions 45-46 |
| S-021 | done | local | Set HEARTBEAT_URL_NIGHTLY_CLOSE on servers (core-infra I-08) |
| S-022 | done | local | Medal list assumed (assumptions 50-52); replace the data when badges.ts arrives |
| S-023 | done | local | Same builder as the day's progress block |
| S-024 | done | local | Church Admin side of the exchange comes with S-060 |
| S-025 | done | local | Grace window 24h until the owner confirms (assumptions 1, 55) |
| S-026 | dropped |  | The owner has no E3traf source (26 Nov 2026); there is nothing to compare with. The assumed rules became the owner's (assumptions marked `owner, 26 Nov 2026`) |
| S-030 | done | local | Needs PHONE_HMAC_KEY on each server (stable: changing it breaks matching) |
| S-031 | done | local | Pure function; used by linking (S-032) once people are synced (S-050) |
| S-032 | done | local | Join church = INTEGRATION_TENANT_ID (#90); 5 tries/account/day (#89); linked profiles only by review (#91) |
| S-033 | done | local | Reviewer needs view on the cohort or priest (#96); medals kept on reject (#95, owner to confirm) |
| S-034 | done | local | Twin rules as data-free domain (#98); suggestion = unlinked same family with birth date (#100) |
| S-035 | done | local | Invite = signed token (church+cohort), 30 days (#101); tier +1 on name in class (#102) |
| S-036 | done | local | Code 8 chars, 10 min, single use, HMAC only (#104); new test guards RLS on every profile_id table |
| S-037 | done | local | Link notice keyed per profile+account (#107); own-link removal, never the last |
| S-038 | done | local | Unlock length and lock delays assumed (assumption 61) |
| S-039 | done | local | Real FCM needs the makhdoum project's service account (FCM_SERVICE_ACCOUNT_JSON) |
| S-040 | done | local | Kinds and default times assumed (assumption 65) |
| S-041 | done | local | Texts are placeholders (assumption 67); the owner provides the final ones |
| S-042 | done | local | Feature switches (S-070/S-071) must also stop it once they exist |
| S-043 | done | local | profile.linked is emitted by linking (S-032); its handler is tested with a published event |
| S-044 | done | local | Periods are program data (version 3: 7 and 30 days) |
| S-050 | done | local | One key per church (INTEGRATION_API_KEY + INTEGRATION_TENANT_ID); stage by study year is assumed (#74) |
| S-051 | done | local | Email not kept; non-approved disables and revokes sessions; servant program on provisioning |
| S-052 | done | local | Scopes resolved at check time; priest is kind=priest; follow_servants = view of servants (#85) |
| S-053 | done | local | Pending + 202 since S-051/S-052; three-order test proves identical tables |
| S-054 | done | local | Run per kind in pages; alert = error log + Sentry on after_resend (#110) |
| S-055 | done | local | Guide docs/church-admin-sync.md; import script tested on an invented export |
| S-056 | done | local | needs_encouragement assumed, E3traf followup.ts missing (#111); fixed query count tested |
| S-057 | done | local | NOTEBOOK_READER port (#114); allowed-field test on both responses |
| S-058 | done | local | Append-only by trigger (#118); reads logged in the same transaction |
| S-059 | done | local | Signed envelope, retries recorded per attempt (#120); ping on the server key until S-072 |
| S-060 | done | local | Dates in with source church_admin; self dates out as sacrament.recorded; never echoed |
| S-061 | done | local | Digest Sunday 12:00 (#123), link-request push throttled per cohort (#124) |
| S-062 | done | local | NOTEBOOK_RULES port; GET needs view, PUT set_rule (#126); owner notified (rule_changed) |
| S-063 | done | local | New part from tomorrow (#129); op_id on enrollment; logged and notified |
| S-064 | done | local | 200 chars, 5 sends/day (#130); text written by programs from an event |
| S-065 | done | local | Servants cohort id servants-<service> (#131); same routes and privacy |
| S-070 | done | local | Defaults as reference data (#132); service > stage > church |
| S-071 | done | local | FeatureKey in platform, guard in features, FEATURE_GATE port (#135) |
| S-072 | done | local | core-admin client app + admin permission from sync (#137); change log + feature.changed |
| S-073 | done | local | Settings in platform (#139); join role self from the minimum study year (#140) |
| S-074 | done | local | Level carried over (#141); foreign personal rule ends today (#142) |
| S-075 | done | local | Confirmation = first name (#143); erasers per module (#144) |
| S-076 | done | local | Limits in config; routes.md + check; 403 sweep; audit in docs/security.md (#146) |
| S-077 | done | local | Script, seed, local results and query fixes done; the k6 run waits for the first staging release (#147) |
| S-078 | done | local | Integrity report per church (#148); docs/restore.md: monthly drill on the production server (core-infra job), never on staging (design 16) |
| S-079 | done | local | Webhook on client_app (#149); same sender, target per delivery |
| S-081 | done | local | Days range, about, medal progress, a child's medals and days for the servant, thirst and last communion in the class list |
| S-108 | done | local | No test file runs across Cairo midnight: about 20 integration files take "today" once at load, and QA C-5 failed when a run crossed midnight (reproduced: 2 of 8 fail with a stale today). `test/int/clear-of-midnight.ts`, called by the integration and e2e setup, waits out the last 3 minutes of the Cairo day before a file loads; its own test covers the margin and the 23 and 25 hour days |
| S-109 | done | local | `person.update_requested` carries `approved_by_uid`, the Church Admin uid of the servant who approved (asked by Church Admin's developer, owner 2 Dec 2026; null when that user is no longer active). The backend brief says what changed: the dashboard's own users, `person.linked`/`unlinked` optional |
| S-107 | done | local | `npm run staging:full` signs in to the dashboard with ADMIN_EMAIL and ADMIN_PASSWORD of a system admin (S-106) and names the run's church; without them it checks only that a Firebase token is refused |
| S-106 | done | local | The dashboard's own users (owner, 1 Dec 2026): system admins with email and password on the server, invites by an owner, every church with `?church=`; Church Admin's admin flag opens nothing; first owner by the server command (#229, #230) |
| S-105 | done | local | The dashboard released and tested live on staging (owner, 1 Dec 2026): 4d82943 on staging, khen-efi-admin on `https://admin.139-99-105-53.sslip.io` (khen-efi-infra I-18), 24/24 live steps, test data removed (docs/release.md, step 5) |
| S-104 | done | local | The API's traffic per Cairo day (owner, 1 Dec 2026): `request_count` with app, route template and status class, no IP or user, kept 400 days; `GET /v1/admin/traffic` (#228) |
| S-102 | done | local | The dashboard's users list `GET /v1/admin/people`: name, stage, classes, linked, last active day; each person shown written to access_log (#226, owner 1 Dec 2026) |
| S-101 | done | local | The dashboard's numbers `GET /v1/admin/stats`, counts only (#225); the read-only `insights` module (#227, owner 1 Dec 2026) |
| S-100 | done | local | The dashboard pings Church Admin with its admin session (`POST /v1/admin/church-admin/ping`); the server-key route stays (#224). `AdminWork` in platform holds the admin check the features table and the integrity report shared |
| S-103 | done | local | CI runs locally (owner, 1 Dec 2026): `npm run pre-pr` records the files it passed, the pre-push hook refuses others, GitHub Actions only by hand |
| S-099 | done | local | GitHub Actions (owner, 1 Dec 2026): `npm run ci` with the embedded PostgreSQL and the Auth Emulator, and a Docker image build, on every push and pull request; no secrets, no deploy |
| S-098 | done | local | `docs/api/church-admin-backend.md`: the one-page brief for Church Admin's backend, in its package; both secrets go to it at once (staging's `coreEvents` secret made ahead of the URL, khen-efi-infra I-14) |
| S-097 | done | local | The product is Khen Efi (owner, 1 Dec 2026): this repository is khen-efi-api, Swagger says "Khen Efi Core API", the guides, Postman and the design doc carry the name; the contract and internal names stay (`/v1`, `client_app`, `coreEvents`, `core:`, the token issuer, the database roles) |
| S-096 | done | local | Church Admin's screens and the dashboard tested live through a temporary switch of their sign-in project (owner, 1 Dec 2026): 48/48 steps, all 83 endpoints on 8e5d532; settings back as before, test data removed. The live test hides tokens in failure messages |
| S-095 | done | local | Hand-off: each guide opens with "Start here" (where sign-in plugs into the existing makhdoum code and the shared `core_domain`, the fixes in order, file:line at makhdoum `8ed0d2a`) and maps every screen of the existing app and skins to its calls |
| S-094 | done | local | The CORS preflight allows `X-Request-Id`, `X-Client-App` and `X-Client-Version`, which `core_domain` sends on every call |
| S-093 | done | local | CORS for browser apps from `CORS_ORIGINS` (#222); the class list's schema gets its own name (`CohortItemDto`) and sends the `deleted` and `updated_at` the contract promised (#223) |
| S-092 | done | local | `npm run staging:full`: every reachable operation on the live server (50 full flow, 33 refusals), 35/35 on 1 Dec 2026 (78df2da); Church Admin's sessions need a key of the project its client app points to |
| S-091 | done | local | Hand-off per app: makhdoum-app.md and church-admin.md, one Postman collection each, one zip each from `npm run pipeline`; `npm run staging:smoke` passed 24/24 on the live staging server (1 Dec 2026, 78df2da) |
| S-090 | done | local | The Sundays of the Great Fast and Good Friday are reminded again (owner) |
| S-089 | done | local | E3traf's Coptic calendar ported; E3traf's 2026-2027 results as a fixture, every day matches; no metanoias on weekends and the fast only on fast days (#219-221) |
| S-088 | done | local | A 120th complete day marked late moves the part as if on time; complete_days capped at days_needed before the close (#218) |
| S-087 | done | local | Owner's answers after the QA scenarios: sign-out, delete account, unread counter, upcoming rule, deacon/married/photo, sacraments wait for their person (#209-217) |
| S-086 | done | local | Points (items reached, complete days, finished books) and one board per school year; servants see their people's years (#185-190) |
| S-085 | done | local | The priest writes the new-book push (notify_text); one generic text for edit decisions |
| S-084 | done | local | Fasting reminders: Coptic calendar on the server; Wednesday and Friday, eve of each big fast, Lent's stations, at the profile's hour (#181-184) |
| S-083 | done | local | A person asks to change their data; the class servant decides; core: changes at once, Church Admin people via person.update_requested (#174-180) |
| S-082 | done | local | Library module: the priest adds Drive links for the church or chosen stages; shelf with reading; counts for servants; optional push (#167-173) |
| S-080 | done | local | Written profile from the class link opens at once (owner: the link is the approval); continues a safe Church Admin match or a new profile (#161-166); design 1.6 |
