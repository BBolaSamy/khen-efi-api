# Security pass (S-076)

What protects the Core, where each protection is tested, and the dependency audit. Rerun the
audit before each release.

## Checks that run on every change (`npm run check:all`)

| Protection | Where | Test |
| --- | --- | --- |
| Row-level security on every table with `profile_id`; only two credential tables are exempt (`claim_code`, `profile_unlock`) | migrations | `test/int/claim.int-spec.ts` ("every table with profile_id has row-level security") |
| Every `/v1/profiles/{id}` route answers 403 to an account the profile is not linked to | auth guard | `test/int/security.int-spec.ts` |
| Every `/v1/people/{ref}` route answers 403 to a servant without an assignment on the person | supervision | `test/int/security.int-spec.ts` |
| Every route that reads another person's data is marked and writes `access_log`; `docs/routes.md` lists them and fails when out of date | `@ReadsOthersData`, `npm run routes:check` | `test/int/security.int-spec.ts`, `test/int/access-log.int-spec.ts` |
| Followers see progress only: a test fails on any field outside the allowed list | supervision DTOs | `test/int/follower-reads.int-spec.ts` |
| No token, phone, name, PIN, claim code, push token, email or server key in a log line | `platform/logging/logger.ts` | `src/platform/logging/logger.spec.ts` |
| The service refuses to run as the table owner or with BYPASSRLS | `platform/database/runtime-role.ts` | `test/int/roles-and-migration.int-spec.ts` |
| No Auth Emulator in production | `platform/config/config.ts` | `src/platform/config/config.spec.ts` |

## Rate limits

All in configuration (`RATE_LIMIT_<NAME>`, defaults in `platform/config/config.ts`):

| Name | Default | Applies to |
| --- | --- | --- |
| `exchange_per_ip_per_minute` | 30 | sign-in, per address |
| `exchange_per_identity_per_minute` | 10 | sign-in, per Firebase user |
| `refresh_per_ip_per_minute` | 60 | refresh, per address |
| `join_per_account_per_day` | 5 | linking a child (counted in the database) |
| `join_per_ip_per_day` | 20 | linking a child, per address |
| `claim_per_account_per_hour` | 5 | "I have a code" |
| `claim_per_ip_per_hour` | 20 | "I have a code", per address |
| `unlock_per_ip_per_minute` | 30 | PIN unlock, per address (on top of the profile's growing lock) |
| `encourage_per_servant_per_day` | 5 | encouragement |
| `integration_per_minute` | 1200 | Church Admin's server key, per church |

Counts are kept in memory per instance (design section 15: one instance today). A second
instance would need a shared store; that is a decision for the owner.

## Dependency audit, 21 November 2026

`npm audit --omit=dev`: 0 critical, 4 high, 8 moderate. None is fixable without a major
version change, so none was changed blindly:

| Package | Severity | Path | Assessment |
| --- | --- | --- | --- |
| `prisma` → `@prisma/config` → `deepmerge-ts`, `effect` | high | the Prisma CLI's config loader | Runs at migrate time on our own config file, never on user input. Fix: Prisma 7 (a major upgrade): plan it as its own change |
| `firebase-admin` → `@google-cloud/firestore`, `@google-cloud/storage` → `uuid`, `teeny-request`, `retry-request` | moderate | Firestore and Storage clients | The Core uses only Auth and Messaging from `firebase-admin`; these clients are never called. Follow `firebase-admin` releases |

Development-only packages add 19 moderate findings (test and build tools); none ships in the
image.

## For the owner

- Upgrade to Prisma 7 as its own change, with the full test suite.
- Decide whether rate limits need a shared store before running more than one API instance.
