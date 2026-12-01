# Load test (S-077)

## How to run it

1. Seed a database with 10,000 profiles and a year of history each (3.65 million days), with
   a ready session per profile. Invented data only; the script refuses `ENVIRONMENT=production`.

   ```
   npx ts-node --transpile-only scripts/load-seed.ts        # LOAD_PROFILES, LOAD_DAYS to change
   ```

   It writes `load/tokens.csv` (git-ignored): one refresh token and profile per line. A refresh
   token works once, so each run uses fresh lines (`LOAD_OFFSET`), or seed again.

2. Start the service against that database with the refresh limit raised: every virtual user
   comes from the same address, which the per-address limit (60 a minute) would stop:
   `RATE_LIMIT_REFRESH_PER_IP_PER_MINUTE=1000000`.

3. Run the daily path (refresh, load today, mark three items, read progress) at a 2,000-user
   peak:

   ```
   k6 run -e BASE_URL=https://api.staging.<domain> load/day.js
   ```

   Where k6 cannot run, `scripts/load-local.ts` drives the same path from Node and prints the
   same figures (`LOAD_USERS`, `LOAD_SECONDS`, `SERVER_PID` for CPU and RAM).

## Status

The k6 run at 2,000 users belongs on the staging server (S-009, khen-efi-infra's I-05). It has
not run yet. Staging exists since 1 December 2026 (VPS-1, Singapore); the run needs the seed
loaded into its database and the refresh limit raised there, and the k6 installed on the
development Mac is an Intel build that cannot run. Everything else below was measured locally.

## Local results, 21 November 2026

Machine: Apple M1 Pro, 8 cores, 16 GB. The API (one Node process), PostgreSQL 18 and the load
driver share it. Data: 10,006 profiles, 3,650,000 days.

200 concurrent users, each looping with only 200 ms between rounds: a stress test far above
real use (a real user marks a few times a day), meant to find the ceiling of one instance.

| Call | Count | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| refresh | 200 | 202 | 509 | 542 |
| day | 5,587 | 371 | 424 | 518 |
| mark | 16,761 | 405 | 512 | 546 |
| progress | 5,587 | 381 | 472 | 510 |

- 28,135 calls in 60 s: **469 requests a second**, **0 errors**.
- API process: CPU 267% on average (284% at most, of 800%), memory 306 MB (317 MB at most).
- At this load the instance is saturated, so latency is queueing: at 40 users the same calls
  answer in well under 100 ms. The first seconds after a cold start dropped 26 of 200
  sign-ins once (not reproduced in three later runs); staging should confirm with k6.

Before the changes below, the same run gave 377 requests a second with p50 of 450 to 525 ms.

## Queries examined on the full seed (`EXPLAIN ANALYZE`)

| Query | Time | Plan |
| --- | --- | --- |
| A day by its key | 0.05 ms | `day_log_pkey` |
| A year of days (late mark, rebuild) | 2.4 ms | `day_log_pkey` |
| The current enrollment with its program (one join) | 0.3 ms | `enrollment_profile_id_started_at_key` |
| A nightly batch of 500 profiles | 0.4 ms | `enrollment_profile_id_started_at_key` |
| Mark events of a day | 0.02 ms | `mark_event_profile_id_day_idx` |
| Progress row | 0.02 ms | `progress_pkey` |
| Class summary, 100 members, 7 days | 0.1 ms | `daily_summary_pkey` (empty locally) |
| Medals of 100 members | 0.2 ms | `medal_award_profile_id_medal_key_key` (empty locally) |
| **Every profile with days (rebuild script)** | **3,062 ms** | full scan of `day_log`: **removed** |

No query on the daily path takes more than 3 ms. The one above 50 ms was the progress rebuild
script's list of profiles; the script now pages through enrollments, 200 profiles per
transaction, and rebuilds all 10,006 profiles in 96 s.

## What changed because of this test

- **Queries per call cut**: a day read went from 30 queries to 21, a mark from 40 to 29, a
  progress read from 28 to 19. Done by reading the current enrollment and the account's link
  in one joined query each, by caching what never changes (published program versions,
  medal definitions, the default feature settings), and by checking one feature without
  reading the feature catalog.
- **Budgets in a test**: `test/int/query-budget.int-spec.ts` fails if those numbers grow.
- **The query counter now counts**: it was switched on by `ENVIRONMENT=test`, which a local
  `.env` overrides, so the "fixed number of queries" check of S-056 compared zero to zero.
  It now uses `PRISMA_QUERY_EVENTS=1`, set by the test environment, and both tests check that
  queries were counted.

## For the owner

- Run `load/day.js` on staging once it exists, and add its table here.
- At the measured ceiling, one instance serves about 470 requests a second on this laptop;
  the staging run tells what the chosen server gives.
