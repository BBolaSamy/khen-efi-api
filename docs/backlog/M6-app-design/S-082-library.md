# S-082 The church library

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | library (new, owner 27 November 2026), supervision, programs, notifications |
| Depends on | S-081 |
| Design | `docs/app-design-gap.md` M2; section 5 (the library module) |

**As the priest, I share books with my church from Church Admin as Google Drive links; as a
makhdoum, I see the books for my stage and keep my place.**

The owner's answers (27 November 2026): no file is kept, the priest gives a Drive URL; the
priest only adds books; each book is for the whole church or the stages chosen; a new module.

## Backend
- [x] `POST /v1/library/books` (Church Admin, priest only): title, author, category, pages,
      note, a Drive link (one file, https), stages (empty: the whole church), notify. 403 for a
      servant, 422 for another link or an unknown stage. The same `op_id` adds one book.
- [x] `DELETE /v1/library/books/{id}` (priest only): leaves every shelf, keeps the rows.
- [x] `GET /v1/library/books` (any servant): every book with `opened_count`, `finished_count`.
- [x] `GET /v1/profiles/{id}/library`: the books for the profile's stage, newest first, with
      «جديد» (7 days, until opened) and the profile's own reading.
- [x] `POST /v1/profiles/{id}/library/{book}/reading`: opened on the first call, then page and
      finished; the same `op_id` changes nothing; a book not on the shelf is 404.
- [x] With `notify`, one push of kind `library` to each reader of its stages, after the commit.
- [x] The feature key `library`, on for the church; the routes answer 403 `feature_disabled`
      when it is off.
## Notes
- The Core never opens the link, so it cannot check that the file is shared (assumption 167).
- The push says what the priest writes (`notify_text`, S-085), or a generic text.
