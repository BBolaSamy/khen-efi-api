# Design conformance

How `khen-efi-api` maps to `docs/system-design.md`, section by section, and what keeps it that way.
Checked against design version 1.6 on 27 November 2026. When the design changes, update this
page in the same pull request as the code.

## Shape: a modular monolith (sections 3, 4, 5, 19)

One NestJS service, one PostgreSQL database, one Docker image. `src/` holds only:

```
src/
  main.ts, bootstrap.ts, app.module.ts, preload-env.ts
  platform/     # transaction + RLS, auth guard, outbox, jobs, logging, ports, time
  modules/
    identity/  programs/  notebook/  progress/
    supervision/  notifications/  features/  library/  integration/  insights/
    example/   # the template to copy (S-002); loaded outside production only
db/             # schema.prisma + migrations (RLS policies are SQL in migrations)
```

Every module has `<name>.module.ts`, `index.ts`, `events.ts`, `api/`, `application/`,
`domain/`, `infra/`, and exports **one** service, `<Name>Service`.

### Enforced on every change (`npm run check:all`)

| Rule (design) | Check |
| --- | --- |
| Import another module only through its `index.ts`, in the "Depends on" direction, no cycles (5) | `check:boundaries` (`index-only`, `allowed-dependency`, `no-cycles`); `boundaries.config.json` mirrors the table |
| `platform` depends on no module (5) | `check:boundaries` (`platform-independent`) |
| `domain/` has no NestJS and no database (5) | `check:boundaries` (`pure-domain`); only `platform/time` (pure Cairo-day helpers) is allowed, and it is itself kept pure (`pure-time`) |
| A controller never calls a repository (5) | `check:boundaries` (`api-no-infra`, `no-system-work-in-api`) |
| `src/` holds modules, platform and the entry files only (4) | `check:boundaries` (`src-layout`) |
| Exactly the ten modules; each has the layout and exports one service named after it (4, 5) | `scripts/boundaries/modules.spec.ts` |
| A module never reads another module's tables (5) | Code review; see "Tables" below for the owner of each table |
| RLS on every table with `profile_id` (5, 17) | `test/int/claim.int-spec.ts` |
| Nothing in `/v1` removed or retyped (4, 11) | `openapi:check`, `openapi:breaking` |

## Modules, dependencies and tables (section 5)

| Module | Depends on | Tables in the design | Also owns (added by stories) |
| --- | --- | --- | --- |
| `identity` | nothing | `account`, `account_identity`, `device`, `profile`, `account_profile`, `link_request` | `session`, `refresh_token` (the Core session, 7), `person_phone` (phones as HMAC, 7), `profile_contact` (numbers a person wrote, S-080), `edit_request` (a person's change, decided by the servant, S-083), `profile_photo` (the photo the person sets, S-087), `claim_code` (servant's code, 7), `profile_unlock` (PIN, 7), `tenant` (the church, 17), `system_admin`, `system_admin_invite` (the dashboard's own users, S-106) |
| `programs` | identity | `program`, `program_version`, `enrollment` | |
| `notebook` | identity, programs, progress | `rule_version`, `day_log`, `mark_event`, `sacrament_event` | |
| `progress` | programs | `progress`, `medal_def`, `medal_award` | |
| `supervision` | identity, progress | `cohort`, `cohort_member`, `supervision`, `daily_summary`, `access_log` | `encouragement_op` (each encouragement's op_id and first answer, QA 30 November 2026) |
| `notifications` | identity | `notification_pref`, `inbox_item` | |
| `features` | programs, supervision | `feature`, `feature_setting`, `feature_change_log` | `feature_default` (reference data), `church_setting` (general settings, 10) |
| `library` | identity, programs, supervision | `library_book`, `library_reading` (added with the module, owner 27 November 2026) | `library_reading_op` (each reading write's op_id and first answer, QA 30 November 2026) |
| `integration` | all of the above | `sync_state`, `webhook_delivery` | `webhook_attempt` (each attempt, 12), `pending_record` (held until the person arrives, 12), `reconcile_run`, `reconcile_seen` (nightly reconciliation, 12) |
| `insights` | identity, programs, notebook, progress, supervision | `request_count` (the API's traffic, S-104) | none: the numbers and the users list are asked of each module's service (S-101, S-102) |
| `platform` (not a module) | none | `client_app`, `outbox` | |

Each table is read and written only by its module's `infra/` repositories. Platform's integrity
report (S-078) counts rows of every table generically from the catalog and asks notebook for
the latest day through the `NOTEBOOK_STATS` port.

### Ports

Where a module needs another it may not import, platform holds the contract and the owning
module provides it; the caller resolves it at runtime. No port creates a dependency the design
forbids.

| Port (`src/platform/...`) | Provided by | Used by |
| --- | --- | --- |
| `auth/profile-access` (`PROFILE_ACCESS`) | identity | the auth guard |
| `auth/admin-access` (`ADMIN_ACCESS`) | identity (its system admins, S-106) | platform's `AdminWork` (`auth/admin-work`: the admin check and the church a route works on), used by the integrity report, features, integration's ping and insights |
| `ports/feature-gate` (`FEATURE_GATE`) | features | identity (the picker), notifications, supervision (a servant's person routes and board), library (the servants' list): section 10 |
| `ports/church-settings` (`CHURCH_SETTINGS`) | features | identity (minimum study year, 7) |
| `ports/notebook-reader`, `ports/notebook-rules` | notebook | supervision (follower reads, set rule, 9; the points of the board, S-086; "marked" after a mark taken back, and the digest's sacrament dates) |
| `ports/library-reader` (`LIBRARY_READER`) | library | supervision (finished books on the points board, S-086) |
| `ports/notebook-stats` (`NOTEBOOK_STATS`) | notebook | platform's integrity report (16) |
| `ports/notification-texts` (`NOTIFICATION_TEXTS`) | programs | notifications (texts and default item reminder times are stage data, 13 and 14; the enrolled profiles, for the fasting reminders) |
| `ports/item-reminders` (`OPEN_ITEMS`) | notebook | notifications (today's unfinished items, for the item reminders, 13) |
| `ports/notification-request` (event `notification.requested`) | published by programs for notebook, progress and library notifications | notifications |

## Events (section 5)

| Module | Emits (design) | Also emits | Listens to |
| --- | --- | --- | --- |
| identity | `profile.linked` | `link.requested`, `link.rejected`, `profile.joined_class`, `edit.requested`, `edit.decided`, `profile.unlinked` (the data was deleted) | |
| programs | `enrollment.changed` | `notification.requested` (a reminder written from the stage's texts) | |
| notebook | `day.marked`, `sacrament.recorded` | `days.forgotten` (a rejected link's days were deleted) | `enrollment.changed`, `link.rejected` |
| progress | `day.closed`, `level.up`, `medal.awarded` | | `day.marked`, `day.closed` (medals) |
| supervision | none | `encouragement.requested` | `day.marked`, `day.closed`, `days.forgotten` (summaries) |
| notifications | none | `notification.push` (the push after the inbox commit) | `level.up`, `medal.awarded`, `profile.linked`, `encouragement.requested`, `notification.requested`, `edit.decided` |
| features | `feature.changed` | | |
| library | `library.book_added` | | `library.book_added` (asks programs for a notification to each reader) |
| integration | none | | `sacrament.recorded`, `profile.linked`, `link.rejected`, `profile.unlinked`, `link.requested`, `edit.requested`, `edit.decided`, `level.up`, `medal.awarded`, `notification.push` |

A listener in a module that may not import the emitter declares the event's type string and
the fields it reads locally (the "notice" pattern); the type string is the contract.

## Other sections

| Section | Where |
| --- | --- |
| 7 Identity, sign-in, linking, normalization, twins | `identity` (`domain/normalize.ts`, `domain/matching.ts`, `domain/twins.ts`) |
| 8 Engine: mark path, rule versions, streak, tree, levels, medals, sacraments, stage change | `notebook`, `progress`, `programs`; thresholds are data in `program_version` (assumptions list what is not E3traf's) |
| 9 Follow-up, permissions, privacy, set rule, access log | `supervision`; `@ReadsOthersData` and `docs/routes.md` |
| 10 Features and settings | `features` (catalog, settings, guard registered globally; `@FeatureKey` is platform's) |
| The library (owner, 27 November 2026) | `library`; feature key `library`, on for the church by default |
| Points and the board of each school year (owner, 30 November 2026) | `day_log.items_done` written by `notebook`, values in the program version (`points`), the board in `supervision` (`application/leaderboard.service.ts`); feature key `leaderboard`, off for the servant stage |
| 11 API | `docs/routes.md` (generated), `openapi.json`, `docs/api/` (Postman) |
| 12 Church Admin integration, `coreEvents` | `integration`; `docs/church-admin-sync.md`, `docs/church-admin-events.md` |
| 13 Notifications and jobs (every hour item reminders, 00:00, 20:00, Sunday 12:00 Cairo); every reminder a push | `notifications` (`application/item-reminders.ts`, `application/fast-reminders.ts` with the calendar in `platform/time/coptic.ts`, ported from E3traf, S-089); jobs in `notebook`, `progress`, `integration` with `@CairoCron` |
| 15 Jobs inside the service, heartbeats, health | `platform/jobs`, `platform/health` |
| 15 CI and deploy: checks on GitHub Actions and locally, releases by local scripts, image built on staging | `npm run pre-pr` and the pre-push hook (`scripts/hooks/pre-push`) before every push, `.github/workflows/ci.yml` (by hand only), `npm run ci` (`scripts/ci.sh`), `npm run release` (`scripts/release.sh`), `docs/release.md`; the server half is khen-efi-infra's `compose/release/release.sh` |
| 16 Restore | `docs/restore.md` (the monthly drill runs by itself on the production server with the drill key; khen-efi-infra's job) |
| 17 Security, rate limits, load | `docs/security.md`, `docs/load-test.md` |
| 18 Data model | `db/schema.prisma`; tables above |

## Not in this repository

Servers, Docker Compose for staging and production, backups, the monthly restore job, TLS and
monitoring are `khen-efi-infra`'s (sections 4, 15, 16), and so is the server half of a release
(`compose/release/release.sh`, khen-efi-infra I-05).
