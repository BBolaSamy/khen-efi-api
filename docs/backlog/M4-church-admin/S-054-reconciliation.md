# S-054 Nightly reconciliation

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration |
| Depends on | S-053 |
| Design | section 12 |

**As the owner, I know every night that the two systems hold the same people.**

## Backend
- [x] `POST /v1/integration/reconcile` takes, per record type, the list of refs with `updated_at`, in pages.
- [x] The response lists refs that are missing or stale in the Core, and refs the Core has that were not in the list.
- [x] The run is recorded; a non-empty difference after the resend raises an alert.
## App
- None.
