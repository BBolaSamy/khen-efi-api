# S-084 Fasting reminders

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | notifications, programs (texts), platform (calendar) |
| Depends on | S-040 |
| Design | `docs/app-design-gap.md` M7; section 13 |

**As a makhdoum, I am reminded at the start of a fasting day, before each big fast, and on
the stations of Great Lent.**

## Backend
- [x] The Coptic calendar on the server (`platform/time/coptic.ts`): Easter, Jonah's fast,
      Great Lent, the apostles', the Virgin's and the nativity fasts, the Wednesday and Friday
      fast and its exceptions, Lent's stations; unit tests against known dates.
- [x] Every hour, one push of kind `fast_reminder` to each enrolled profile whose hour it is
      (07:00 by default), once a day: the eve of a big fast, else a station, else Wednesday
      or Friday. Nothing on other days.
- [x] The profile moves or turns it off in `notification-prefs`; it belongs to the notebook
      feature.
## Notes
- The texts and the list of stations are placeholders for the owner.
