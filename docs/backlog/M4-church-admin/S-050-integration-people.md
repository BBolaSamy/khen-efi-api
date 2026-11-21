# S-050 Integration key and people sync

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration, identity |
| Depends on | S-004, S-030 |
| Design | section 12 |

**As Church Admin's backend, I send a person and the Core keeps one profile for him.**

## Backend
- [ ] `/v1/integration/*` accepts a server key (`INTEGRATION_API_KEY`) and no user session; a wrong key returns `401`.
- [ ] `PUT /v1/integration/people/{ref}` with the full record: name, gender, birth date, study year, family ref, phones of the person, father and mother, `updated_at`.
- [ ] It creates or updates the profile with that `person_ref`; sending the same body twice changes nothing; an older `updated_at` than the stored one is ignored.
- [ ] Phones are stored as HMAC only. The address, if sent, is dropped.
- [ ] A person flagged deleted is archived; spiritual data is kept.
- [ ] Table `sync_state` records the last accepted `updated_at` per record.
## App
- None.
