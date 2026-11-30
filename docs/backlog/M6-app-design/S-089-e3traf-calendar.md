# S-089 The Coptic calendar exactly as E3traf

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | platform (time), notifications, notebook, programs |
| Depends on | S-084 |
| Design | section 8 (rule), section 13 (reminders) |

The owner gave E3traf's calendar content (`e3traf-content/calendar`, commit 8209f87) on 30
November 2026: calculate exactly as it does.

## Backend
- [x] `platform/time/coptic.ts` ports E3traf's rules: the Coptic date (Julian Day Number),
      Easter, the Theophany (19 or 20 January), the occasions (Holy Week, the Fifty), the
      feasts, the season fasts with the Epiphany paramoun, Wednesday and Friday, abstinence and
      metanoias on Saturdays and Sundays, the kept days of a fast.
- [x] E3traf's day-by-day results of 2026 and 2027 are a fixture: every day matches (fast,
      abstinence, occasion, feasts, the fasts and their kept days). The Nayrouz is 1 Tout every
      year of 1900-2099.
- [x] Fasting reminders use it: the paramoun's eve; the stations of the Great Fast (its
      Sundays, Palm Sunday, Covenant Thursday, Good Friday, Easter, owner S-090).
- [x] A day's notebook leaves out the metanoias on Saturdays and Sundays and the fast on days the
      church does not fast and keep, whatever the rule sets (`calendar` on program items).
## Notes
- The Synaxarium reading of the day and E3traf's father's fasting plan stay in the app.
