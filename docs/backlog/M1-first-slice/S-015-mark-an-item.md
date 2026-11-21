# S-015 Mark an item

| | |
| --- | --- |
| Milestone | M1-first-slice |
| Module | notebook |
| Depends on | S-014, S-007 |
| Design | section 8 (path of a mark) |

**As a makhdoum, I mark an item and immediately see my day updated.**

## Backend
- [ ] `POST /v1/profiles/{id}/days/{day}/marks` with `op_id`, `item`, `value` returns the updated day shape.
- [ ] Table `mark_event`: one immutable row per accepted mark, unique on `(profile_id, op_id)`.
- [ ] The same `op_id` sent twice changes nothing and returns the same result.
- [ ] An item that is not in that day's rule returns `422`; a value above the target is capped, a negative one is refused.
- [ ] `complete` is calculated by one pure function in `notebook/domain` and stored on `day_log`.
- [ ] `day_log`, `mark_event` and the event `day.marked` are written in one transaction.
- [ ] A day that is not editable returns `409 conflict`.
## App
- [ ] The mark shows at once. Without a connection it waits in the offline queue and is sent later with the same `op_id`.
