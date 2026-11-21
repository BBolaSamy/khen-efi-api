---
name: story
description: Implement one named backlog story end to end and merge it into staging.
argument-hint: "S-014"
disable-model-invocation: true
---

Implement story $ARGUMENTS only, following steps 2 to 7 of the `build` skill
(`.claude/skills/build/SKILL.md`). If one of its "Depends on" stories is not `done` in
`docs/backlog/STATUS.md`, say so and stop.
