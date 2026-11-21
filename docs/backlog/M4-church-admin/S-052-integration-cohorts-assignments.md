# S-052 Cohorts, memberships and assignments

| | |
| --- | --- |
| Milestone | M4-church-admin |
| Module | integration, supervision |
| Depends on | S-050 |
| Design | section 9, section 12 |

**As the Core, I know who belongs to which class and who may follow whom, from Church Admin alone.**

## Backend
- [ ] `PUT /v1/integration/cohorts/{ref}` (name, kind, parent service, study year) and `PUT /v1/integration/assignments/{ref}` (who, on what, scope, permissions, or membership).
- [ ] Tables `cohort`, `cohort_member`, `supervision`.
- [ ] A servant's assignment becomes `supervision` rows over the cohort's members, limited by its scope (boys, girls, study year), with permissions `view`, `set_rule`, `follow_servants`.
- [ ] The priest's role gives `view` and `set_rule` over every servant and makhdoum of the tenant.
- [ ] Removing an assignment removes the permission at once.
- [ ] A makhdoum's membership in a service sets the stage program of his profile.
## App
- None.
