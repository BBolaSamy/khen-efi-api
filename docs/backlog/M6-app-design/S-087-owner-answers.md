# S-087 What the owner asked after the QA scenarios

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | identity, notebook, notifications, supervision, integration |
| Depends on | the QA scenarios (`docs/qa-scenarios.md`) |
| Design | section 7 (basic data, isolation), section 12 (sync) |

The owner's answers of 30 November 2026: a normal sign-out; build what was missing (account
deletion, the upcoming rule, the person's own facts, sacrament dates for people not synced);
show the bell's counter; the guardian flows are not a priority; Church Admin keeps what it
deletes.

## Backend
- [x] `POST /v1/auth/sign-out`: the session ends on the server; with `device_id`, its pushes.
- [x] `DELETE /v1/account` (`confirm: DELETE`): the account and the data of the profiles only
      it opens; shared profiles keep theirs; Church Admin people stay, empty.
- [x] `unread_count` on every inbox page.
- [x] `upcoming` on the rule screens (the profile's and the servant's, and the `PUT` answer).
- [x] `GET`/`PUT /v1/profiles/{id}/facts` (deacon, married, marriage date) and
      `GET`/`PUT`/`DELETE /v1/profiles/{id}/photo` (an image of at most 300 KB); both in
      `/about`, both deleted with the profile's data.
- [x] Sacrament dates for a person not synced yet: 202, kept, recorded when he arrives.
- [x] `counts` keep records deleted with `deleted: true`; a body over its limit is 422.
