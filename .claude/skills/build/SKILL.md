---
name: build
description: Work through the whole backlog without supervision, story after story, resuming from docs/backlog/STATUS.md.
disable-model-invocation: true
---

Build the backlog. Do not ask for approval between stories.

Repeat until a stop condition:

1. Read `docs/backlog/STATUS.md`. Pick the lowest-numbered story that is `todo` and whose
   "Depends on" stories are all `done`. If none is ready, stop and report why.
2. Read the story file, the design sections it names, `docs/api-conventions.md` and
   `CLAUDE.md`. If the first story has not run yet, read sections 3, 4 and 5 of
   `docs/system-design.md` once.
3. Branch from `staging`. Write one test per Backend line, then the code, until lint,
   typecheck, unit, integration, boundary and OpenAPI checks all pass. Stay inside the story.
4. If part of the story needs something only the owner can give, follow "When something is
   missing" in `CLAUDE.md`: finish what can be finished, record the rest.
5. Open a pull request into `staging` with the story id, each Backend line and the test
   that covers it, and any contract change. When a remote and CI exist, wait for green and
   squash-merge. Before they exist, merge locally into `staging`.
6. Update `STATUS.md`: state, pull request, a one-line note. Tick the Backend lines in the
   story file. If the change touched `src/platform`, authentication or an RLS policy, add
   it to "Needs a human read". Commit these updates.
7. Print one line: story id, done or blocked, what is next.

Stop conditions:

- No story is ready.
- The same check fails three times for the same reason. Mark the story `blocked` with the
  failing output summarised, then continue with the next ready story; stop only if that
  one is blocked too.
- Going on would break a rule under "Never do without asking" in `CLAUDE.md`.

When you stop, print: stories done in this run, stories blocked and what each waits for,
new lines in `docs/assumptions.md`, and the pull requests listed for a human read.
