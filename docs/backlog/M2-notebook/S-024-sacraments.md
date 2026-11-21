# S-024 Confession and communion dates

| | |
| --- | --- |
| Milestone | M2-notebook |
| Module | notebook |
| Depends on | S-015 |
| Design | section 8 (confession and communion) |

**As a makhdoum, I record that I confessed or received communion, as a date and nothing more.**

## Backend
- [ ] Table `sacrament_event`: profile, kind, date, source (`self` or `church_admin`), unique on `(profile_id, kind, date)`.
- [ ] `POST /v1/profiles/{id}/sacraments` with `op_id`, `kind`, `date`. Communion accepts any day in the last 90 days; confession accepts today. Other dates return `422`.
- [ ] These dates do not change `complete`, the streak or the tree; a test proves it.
- [ ] Recording emits `sacrament.recorded`.
- [ ] No free text is accepted or stored.
## App
- [ ] Two actions in the notebook with a date picker limited to the allowed range.
