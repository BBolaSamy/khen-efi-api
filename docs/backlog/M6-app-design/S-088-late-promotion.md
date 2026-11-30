# S-088 A 120th day marked late moves the part as if on time

| | |
| --- | --- |
| Milestone | M6-app-design |
| Module | progress, notebook |
| Depends on | S-020 (levels), S-025 (late marks) |
| Design | section 8 (levels, offline) |

**As a makhdoum without network at night, my level moves exactly as if I had marked on time.**

The owner's answer of 30 November 2026 to QA finding A4.

## Backend
- [x] At the nightly close, the part moves from the day after the one that filled it (its
      120th complete day since it began), and the complete days after that day are the new
      part's, also when a late mark filled a day already closed.
- [x] Until the close runs, `complete_days` shows at most `days_needed`.
