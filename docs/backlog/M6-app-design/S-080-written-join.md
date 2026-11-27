# S-080 A profile written from the class link

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | identity, supervision |
| Depends on | S-032, S-033, S-035 |
| Design | section 7, "A profile written from the class link" (version 1.6) |

**As a makhdoum with my own phone, I open my class link, write my profile, and my notebook opens
once my servant accepts me.** The owner's decision of 27 November 2026, from the app's design
(«انضم لفصلك»).

## Backend
- [x] `POST /v1/profiles/join` with `invite`, `gender`, `study_year` and optional parents'
      numbers: a written profile, always `pending`; Church Admin's people of the class are
      searched and only suggested.
- [x] Without the class link, half a profile, or a number that is not an Egyptian mobile: 422.
- [x] The class servants are told a request waits, even with no one suggested.
- [x] `GET /v1/cohorts/{id}/link-requests` shows `written` next to the suggestions.
- [x] Approve with `person_ref` (a suggestion) or `new_profile: true` (enrolled on its school
      year's stage, `person_ref` `core:…`); either way it joins the class and its numbers are
      kept for the servant. Reject closes it. Only the class's servants decide.
- [x] `GET /v1/profiles/join-requests`: the person sees pending, approved or rejected.
- [x] The servant's person summary carries `contact` (birth date and numbers), optional.
## App
- The join form of the design, the "request reached your servant" screen, and the servant's
  requests screen (accept as new, accept as the suggested person, reject).
## Notes
- Assumptions 161 to 166.
