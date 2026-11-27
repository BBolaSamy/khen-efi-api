# S-083 Edit requests

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | identity, supervision, notifications, integration |
| Depends on | S-080 |
| Design | `docs/app-design-gap.md` M1; section 12 (`coreEvents`) |

**As a person, I ask my servant to correct my data; as the servant, I approve or reject it.**

The owner's answer (27 November 2026): profiles written in the app change at once in the
Core; for Church Admin people the Core tells Church Admin, which updates its record, and the
sync brings it back.

## Backend
- [x] `POST /v1/profiles/{id}/edit-requests`: the join form's fields, checked the same way;
      only what differs is kept (422 when nothing does); one waiting request (409); `op_id`.
- [x] `GET /v1/profiles/{id}/edit-requests` and `POST …/{request}/withdraw`.
- [x] `GET /v1/cohorts/{id}/edit-requests` for the class servant: asked next to held, logged.
- [x] `POST /v1/edit-requests/{id}/approve` and `/reject` (reason): the same decision again
      is 200, the other 409; a servant outside the person's classes 403.
- [x] Approved: a `core:` profile changes now; a Church Admin person's change goes as
      `person.update_requested` and the Core's record waits for the sync.
- [x] The person is told the decision (push `edit_request`); the class servants get
      `coreEditRequest` in Church Admin.
- [x] Edit requests and library readings go with the profile's data.
## Notes
- Church Admin must handle `person.update_requested` (`docs/church-admin-events.md`).
- The decision's push has one generic text (S-085); the app shows the decision.
