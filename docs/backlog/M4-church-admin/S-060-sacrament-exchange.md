# S-060 Sacrament dates both ways

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration, notebook |
| Depends on | S-059, S-024, S-050 |
| Design | section 8, section 12 |

**As a servant or a makhdoum, a confession or communion recorded on one side shows on the other.**

## Backend
- [x] `PUT /v1/integration/people/{ref}/sacraments` adds dates with the source `church_admin`; duplicates are ignored.
- [x] A `sacrament.recorded` event with the source `self` is sent to Church Admin as `sacrament.recorded` with `person_ref`, kind and date. Dates that came from Church Admin are not sent back.
- [x] `last_confession` and `last_communion` in the summary are the latest date from either source.
## App
- None.
