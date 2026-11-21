# S-072 Admin endpoints and change log

| | |
| --- | --- |
| Milestone | M5-features-hardening |
| Module | features |
| Depends on | S-071 |
| Design | section 10 |

**As the system admin, I switch a feature for a service and every change is recorded.**

## Backend
- [x] `GET /v1/admin/features` returns services against features with their effective state.
- [x] `PUT /v1/admin/cohorts/{id}/features/{key}` and the same for a stage, with `op_id`.
- [x] These routes need the `admin` scope; a Church Admin session without the admin permission gets `403`.
- [x] Table `feature_change_log`: who, what, from, to, when. Emits `feature.changed`.
- [x] Turning a feature off deletes no data.
- [x] A small script in `scripts/` calls these routes until the dashboard exists.
## App
- None.
