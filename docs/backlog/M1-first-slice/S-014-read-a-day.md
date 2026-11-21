# S-014 Read a day

| | |
| --- | --- |
| Milestone | M1-first-slice |
| Module | notebook |
| Depends on | S-013 |
| Design | section 8 (path of a mark), section 11 (day response) |

**As a makhdoum, I open today and see my items and what I have marked.**

## Backend
- [x] Table `day_log` keyed by `(profile_id, day)`, marks stored as JSON keyed by item.
- [x] `GET /v1/profiles/{id}/days/{day}` returns the day shape of section 11: items of the rule in force (the program's defaults for now), values, `complete`, `editable`, and a `progress` block.
- [x] A day with no marks returns the items with zero values, not 404.
- [x] `editable` is true for today in Cairo time; a future day returns `422 validation_failed`.
- [x] Another profile's day returns `403`.
## App
- [ ] The notebook screen is drawn only from this response.
