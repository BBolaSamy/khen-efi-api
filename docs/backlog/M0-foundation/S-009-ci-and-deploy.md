# S-009 Pipeline: checks, image, deploy to staging

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-001, core-infra I-05 |
| Design | section 15 (pipeline and branches), version 1.4: local scripts, no hosted CI |

**As a developer, I run one command and see the `staging` branch on the staging server.**

Changed on 26 November 2026: the hosted CI's free minutes ran out, so CI and deploy are scripts
on the owner's machine. There is no GitHub Actions workflow and no registry.

## Backend
- [x] `npm run ci`: lint, typecheck, unit tests, integration tests on PostgreSQL, end to end,
      boundary check, OpenAPI and breaking-change checks, and the migrations against the schema.
      Starts the local database and the Auth Emulator if needed.
- [x] `npm run release -- staging`: every check again on a clean checkout of the tip of
      `staging`; the server builds the image from the commit's source and tags it with the sha.
- [x] The deploy runs migrations as a one-off container before switching `api`, then checks
      `/health` (new version, database up); a failure keeps or restores the previous version
      and fails the command.
- [x] `npm run release -- production`: after typed approval, deploys the image staging built for
      the same code (same tree as `main`). No rebuild.
- [x] `docs/release.md`: checks, release, rollback to a previous sha.
- [ ] `staging` is the default branch; `staging` and `main` are protected (GitHub settings,
      once the repositories are pushed).
## App
- None.
## Notes
- Needs from the owner: the staging server (core-infra I-01 to I-04), its secrets file with the
  API's secrets, and `RELEASE_STAGING_SSH` in `.env`.
- The image and the server's deploy ran on real Docker on 26 November 2026 (amd64, migrations, health, rollback). SSH to a real server is proven by the first release on staging.
