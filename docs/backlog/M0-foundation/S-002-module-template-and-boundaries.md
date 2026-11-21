# S-002 Module template and boundary check

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-001 |
| Design | section 5 |

**As a developer, I add a module by copying a template, and the build stops me when I break a boundary.**

## Backend
- [x] An `example` module with the full layout (`api`, `application`, `domain`, `infra`, `events.ts`, `index.ts`) and one trivial endpoint with a test.
- [x] `npm run check:boundaries` fails when a module imports from another module by any path other than its `index.ts`.
- [x] It fails when a module imports a module that is not in its allowed list, and when `platform` imports any module.
- [x] It fails when a file under `domain/` imports NestJS, Prisma or anything from `infra/`.
- [x] The allowed dependency list is one small config file that mirrors the table in section 5.
- [x] `docs/how-to-add-a-module.md` explains the steps in under one page.
## App
- None.
