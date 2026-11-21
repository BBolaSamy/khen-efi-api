# S-053 Records that arrive before what they point to

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration |
| Depends on | S-052 |
| Design | section 12 (sync guarantees) |

**As the sync, I accept records in any order and end in the same state.**

## Backend
- [x] A membership, assignment or user that points to an unknown person or cohort is stored pending and returns 202.
- [x] When the missing record arrives, pending ones are applied in the same transaction.
- [x] Test: the same set of records sent in three different orders gives identical tables.
## App
- None.
