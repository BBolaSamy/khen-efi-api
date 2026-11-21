# S-031 Match scoring and tiers

| | |
| --- | --- |
| Milestone | M3-profiles-linking-notifications |
| Module | identity |
| Depends on | S-030 |
| Design | section 7 (linking) |

**As the matcher, I score a typed child against synced people and place the result in one of three tiers.**

## Backend
- [x] A pure function takes the typed name, birth date and phone and a list of candidates, and returns the tier and the chosen candidate.
- [x] Names are compared word by word in order (child, father, grandfather; the fourth is optional). One different letter or two swapped letters in a word of four letters or more is a match; shorter words must be equal.
- [x] High: phone and birth date match, at least two of the first three names match, one candidate only. Medium: phone or birth date matches together with the name, or more than one candidate. Weak: anything less.
- [x] The phone matches if it equals any number of the person, the father or the mother in his family.
- [x] Unit tests for each tier, for a misspelt name, and for three names against four.
## App
- None.
