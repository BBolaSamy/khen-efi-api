# S-080 A profile written from the class link

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | identity, supervision |
| Depends on | S-032, S-033, S-035 |
| Design | section 7, "A profile written from the class link" (version 1.6) |

**As a makhdoum with my own phone, I open my class link, write my profile, and my notebook opens
at once: my servant gave me the link.** The owner's decisions of 27 November 2026, from the app's
design («انضم لفصلك»).

## Backend
- [x] `POST /v1/profiles/join` with `invite`, `gender`, `study_year` and optional parents'
      numbers: a written profile that opens at once (`linked`). It continues the person Church
      Admin holds on a safe high match, otherwise a new profile on its stage.
- [x] Without the class link, half a profile, or a number that is not an Egyptian mobile: 422.
- [x] Either way it joins the class (`profile.joined_class`) and its numbers are kept for the
      servant; a new profile's `person_ref` is `core:…`. Nothing waits for the servant.
- [x] `GET /v1/profiles/join-requests`: the person sees pending, approved or rejected.
- [x] The servant's person summary carries `contact` (birth date and numbers), optional.
## App
- The join form of the design; the notebook opens on the answer.
## Notes
- Assumptions 161 to 166.
