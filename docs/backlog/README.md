# Backlog

67 stories, all written in full. Milestones only group them; the work runs straight through.

## How it runs

- `/build` works through the backlog by itself: it takes the next story that is ready,
  implements it, merges it, records it in `STATUS.md`, and goes on. Run `/build` again
  whenever a session ends; it continues from `STATUS.md`.
- `/story S-014` does one named story the same way.
- **Which story is next:** the lowest-numbered story that is not done, not blocked, and whose
  "Depends on" stories are all done. So milestone 3 and 4 interleave: linking needs synced people.
- A story file has a **Backend** list and an **App** list under one id, so backend and
  Flutter build the same thing. `/build` implements the Backend list. The App list is the
  Flutter developer's checklist.
- Each Backend line is something a test proves. A story is done when every line has a
  passing test and all checks are green.

## Stories


### Milestone 0: Foundation

| Story | Title | Depends on |
| --- | --- | --- |
| [S-001](M0-foundation/S-001-repository-skeleton.md) | Repository skeleton | none |
| [S-002](M0-foundation/S-002-module-template-and-boundaries.md) | Module template and boundary check | S-001 |
| [S-003](M0-foundation/S-003-database-roles-and-first-migration.md) | Prisma, roles and the first migration | S-001 |
| [S-004](M0-foundation/S-004-request-transaction-and-rls.md) | Per-request transaction and row-level security | S-003 |
| [S-005](M0-foundation/S-005-errors-request-id-logging.md) | Errors, request id and logging | S-001 |
| [S-006](M0-foundation/S-006-openapi-contract.md) | OpenAPI contract and breaking-change check | S-002 |
| [S-007](M0-foundation/S-007-outbox.md) | Outbox table and worker | S-004 |
| [S-008](M0-foundation/S-008-scheduler.md) | Scheduled jobs in Cairo time | S-004 |
| [S-009](M0-foundation/S-009-ci-and-deploy.md) | Pipeline: checks, image, deploy to staging | S-001, core-infra I-05 |

### Milestone 1: First full path

| Story | Title | Depends on |
| --- | --- | --- |
| [S-010](M1-first-slice/S-010-client-apps-and-sessions.md) | Client apps and Core sessions | S-004, S-005 |
| [S-011](M1-first-slice/S-011-token-exchange.md) | Exchange a Firebase token for a Core session | S-010 |
| [S-012](M1-first-slice/S-012-profiles-and-active-profile.md) | List profiles and select the active one | S-011 |
| [S-013](M1-first-slice/S-013-programs-minimal.md) | Program of a stage | S-012 |
| [S-014](M1-first-slice/S-014-read-a-day.md) | Read a day | S-013 |
| [S-015](M1-first-slice/S-015-mark-an-item.md) | Mark an item | S-014, S-007 |
| [S-016](M1-first-slice/S-016-streak.md) | Streak | S-015 |

### Milestone 2: The notebook, complete

| Story | Title | Depends on |
| --- | --- | --- |
| [S-017](M2-notebook/S-017-rule-versions.md) | Rule versions | S-015 |
| [S-018](M2-notebook/S-018-complete-day.md) | Complete day | S-017 |
| [S-019](M2-notebook/S-019-tree.md) | The tree | S-016, S-018 |
| [S-020](M2-notebook/S-020-levels.md) | Levels | S-018 |
| [S-021](M2-notebook/S-021-nightly-close.md) | Nightly close | S-019, S-020, S-008 |
| [S-022](M2-notebook/S-022-medals.md) | Medals | S-021 |
| [S-023](M2-notebook/S-023-progress-read.md) | Read progress | S-019, S-020 |
| [S-024](M2-notebook/S-024-sacraments.md) | Confession and communion dates | S-015 |
| [S-025](M2-notebook/S-025-late-marks.md) | Late marks and recalculation | S-021 |
| [S-026](M2-notebook/S-026-e3traf-parity.md) | Parity with E3traf | S-019, S-020, S-022 |

### Milestone 3: Several profiles, linking, notifications

| Story | Title | Depends on |
| --- | --- | --- |
| [S-030](M3-profiles-linking-notifications/S-030-name-and-phone-normalization.md) | Arabic name and phone normalization | S-003 |
| [S-031](M3-profiles-linking-notifications/S-031-match-scoring.md) | Match scoring and tiers | S-030 |
| [S-032](M3-profiles-linking-notifications/S-032-join-a-profile.md) | Link a child by matching | S-031, S-050 |
| [S-033](M3-profiles-linking-notifications/S-033-link-requests.md) | Link requests for the servant | S-032, S-052 |
| [S-034](M3-profiles-linking-notifications/S-034-twins-and-siblings.md) | Twins and sibling suggestions | S-032 |
| [S-035](M3-profiles-linking-notifications/S-035-class-invite.md) | Class invite link and QR | S-033 |
| [S-036](M3-profiles-linking-notifications/S-036-claim-servant-profile.md) | Open a servant profile in the makhdoum app | S-051 |
| [S-037](M3-profiles-linking-notifications/S-037-second-account-on-profile.md) | A second account on the same profile | S-033 |
| [S-038](M3-profiles-linking-notifications/S-038-profile-pin.md) | PIN per profile | S-012 |
| [S-039](M3-profiles-linking-notifications/S-039-devices-and-push.md) | Devices and push to the makhdoum app | S-012 |
| [S-040](M3-profiles-linking-notifications/S-040-inbox-and-preferences.md) | Inbox and notification preferences | S-039 |
| [S-041](M3-profiles-linking-notifications/S-041-notification-templates.md) | Notification templates per stage | S-040, S-013 |
| [S-042](M3-profiles-linking-notifications/S-042-tree-reminder.md) | Tree reminder at 20:00 | S-041, S-019, S-008 |
| [S-043](M3-profiles-linking-notifications/S-043-push-on-progress-events.md) | Notifications for level, medal and link | S-041, S-022 |
| [S-044](M3-profiles-linking-notifications/S-044-sunday-reminders.md) | Sunday reminders to the makhdoum | S-041, S-024 |

### Milestone 4: Church Admin

| Story | Title | Depends on |
| --- | --- | --- |
| [S-050](M4-church-admin/S-050-integration-people.md) | Integration key and people sync | S-004, S-030 |
| [S-051](M4-church-admin/S-051-integration-users.md) | Users sync and servant provisioning | S-050, S-011 |
| [S-052](M4-church-admin/S-052-integration-cohorts-assignments.md) | Cohorts, memberships and assignments | S-050 |
| [S-053](M4-church-admin/S-053-pending-references.md) | Records that arrive before what they point to | S-052 |
| [S-054](M4-church-admin/S-054-reconciliation.md) | Nightly reconciliation | S-053 |
| [S-055](M4-church-admin/S-055-first-migration-contract.md) | First migration from Church Admin | S-054 |
| [S-056](M4-church-admin/S-056-cohort-summary.md) | Cohorts and class summary | S-052, S-021 |
| [S-057](M4-church-admin/S-057-follower-reads.md) | A makhdoum's summary and days, for a follower | S-056 |
| [S-058](M4-church-admin/S-058-access-log.md) | Access log and "who follows me" | S-057 |
| [S-059](M4-church-admin/S-059-events-to-church-admin.md) | Events to Church Admin | S-007 |
| [S-060](M4-church-admin/S-060-sacrament-exchange.md) | Sacrament dates both ways | S-059, S-024, S-050 |
| [S-061](M4-church-admin/S-061-push-to-church-admin.md) | Push to servants through Church Admin | S-059, S-056 |
| [S-062](M4-church-admin/S-062-set-the-rule.md) | Setting the rule | S-017, S-057 |
| [S-063](M4-church-admin/S-063-change-level.md) | Changing the level by hand | S-062, S-020 |
| [S-064](M4-church-admin/S-064-encouragement.md) | Encouragement from the servant | S-056, S-040 |
| [S-065](M4-church-admin/S-065-servants-follow-up.md) | Servants follow-up | S-056, S-052 |

### Milestone 5: Features, stage change, hardening

| Story | Title | Depends on |
| --- | --- | --- |
| [S-070](M5-features-hardening/S-070-feature-catalog.md) | Feature catalog and settings | S-052 |
| [S-071](M5-features-hardening/S-071-feature-guard.md) | Feature guard | S-070 |
| [S-072](M5-features-hardening/S-072-admin-endpoints.md) | Admin endpoints and change log | S-071 |
| [S-073](M5-features-hardening/S-073-church-settings.md) | Church settings | S-072 |
| [S-074](M5-features-hardening/S-074-stage-change.md) | Moving between stages | S-052, S-020 |
| [S-075](M5-features-hardening/S-075-delete-profile.md) | Deleting a profile's data | S-058 |
| [S-076](M5-features-hardening/S-076-security-pass.md) | Rate limits and a security pass | S-065 |
| [S-077](M5-features-hardening/S-077-load-test.md) | Load test | S-009 |
| [S-078](M5-features-hardening/S-078-restore-check.md) | Restore check | S-009 |
| [S-079](M5-features-hardening/S-079-external-webhooks.md) | Events for external projects | S-059 |

### Milestone 6: The app's design (27 November 2026)

From checking the app's design against the API (`docs/app-design-gap.md`).

| Story | Title | Depends on |
| --- | --- | --- |
| [S-080](M6-app-design/S-080-written-join.md) | A profile written from the class link | S-032, S-033, S-035 |
| [S-081](M6-app-design/S-081-design-additions.md) | What the app's screens need | S-080 |
| [S-082](M6-app-design/S-082-library.md) | The church library (Drive links) | S-081 |
| [S-083](M6-app-design/S-083-edit-requests.md) | Edit requests | S-080 |
| [S-084](M6-app-design/S-084-fasting-reminders.md) | Fasting reminders | S-040 |
| [S-086](M6-app-design/S-086-points-board.md) | Points and the board of each school year | S-082 |
| [S-089](M6-app-design/S-089-e3traf-calendar.md) | The Coptic calendar exactly as E3traf | S-084 |
| [S-088](M6-app-design/S-088-late-promotion.md) | A 120th day marked late moves the part as if on time | S-020, S-025 |
| [S-087](M6-app-design/S-087-owner-answers.md) | Sign-out, account deletion, the bell's counter, the upcoming rule, the person's facts, waiting sacraments | QA scenarios |
