# S-034 Twins and sibling suggestions

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-032 |
| Design | section 7 (twins) |

**As a guardian of twins or several children, I link each child to the right record.**

## Backend
- [x] When candidates share birth date, phones and father's and grandfather's names, the first name decides: an exact match links; a near match to one links and flags "twin"; a near match to both returns a question with the two first names only.
- [x] `POST /v1/profiles/join` accepts the answer to that question.
- [x] After a link, `GET /v1/profiles/suggestions` offers unlinked siblings from the same family in Church Admin; accepting one goes through the same review as any link.
- [x] Unit tests for the four twin cases of section 7.
## App
- [ ] The "which one do you mean?" question and the "is this also your child?" suggestion.
