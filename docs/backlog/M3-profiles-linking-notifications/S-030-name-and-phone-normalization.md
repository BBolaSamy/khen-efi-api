# S-030 Arabic name and phone normalization

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-003 |
| Design | section 7 (normalization) |

**As the matcher, I compare names and phones in one normal form, so that spelling habits are not differences.**

## Backend
- [ ] Pure functions in `identity/domain`: normalize a name, split it into words, normalize a phone.
- [ ] Every row of the normalization table in section 7 is a unit test, including compound names, Persian keyboard letters, Arabic digits and the +20, 0020, 01 phone forms.
- [ ] A name with non-Arabic letters is rejected by validation.
- [ ] Phones are turned into an HMAC with a secret key (`PHONE_HMAC_KEY`); the plain number is never stored or logged.
## App
- [ ] The name field accepts Arabic letters only.
