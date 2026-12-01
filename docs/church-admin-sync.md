# Church Admin → Core: the sync

For whoever writes Church Admin's sync function (Hasura event triggers and Cloud Functions).
Design section 12 explains why; this page is how. Every example below is a real request the
test suite sends.

## The rules

- **Base URL:** the Core's address per environment, plus `/v1/integration/...`.
- **Auth:** header `X-Integration-Key: <INTEGRATION_API_KEY>`. Never a user session. A wrong or
  missing key is `401 unauthenticated`. The key speaks for one church.
- **Every call is a `PUT` of the full record** with its `updated_at` (ISO 8601, UTC): the time
  of the last change in Church Admin. Send the whole record every time, not the changed fields.
- **Repeating is safe.** A record that is not newer than the last one the Core accepted changes
  nothing and answers `applied: false` with `state: null`. So retry freely, and resend
  everything when unsure.
- **Order does not matter.** A user, membership or assignment that points to a person or cohort
  the Core does not hold yet answers **202** with `state: waiting_for_person` or
  `waiting_for_cohort`, and is applied the moment that record arrives. A class may arrive
  before its service.
- **Ids:** `ref` is Church Admin's own id (letters, digits, `_ . : -`, up to 128). The Core never
  gives Church Admin an id to store. A ref (or uid) in the path that does not fit answers
  `404 not_found`.
- **Deletion:** send the record with `deleted: true` and a newer `updated_at` (the time of the
  deletion). A deletion with the same `updated_at` as the last accepted record is a repeat:
  nothing is deleted (`applied: false`). A person or cohort is archived (spiritual data is
  kept); an assignment is removed at once.

## Retries

| Answer | What the function does |
| --- | --- |
| `200` | Done (`applied` says whether anything changed) |
| `202` | Done; the Core keeps it until what it points to arrives |
| `401 unauthenticated` | The key is wrong: fix the secret, do not retry |
| `404 not_found` | The ref in the path does not fit the pattern: fix it, do not retry |
| `409 conflict` | Reconciliation only: that `run_id` is finished, or was used for another kind; start a new run |
| `422 validation_failed` | The record is malformed: `details.fields` names the field; fix, do not retry |
| `429`, `5xx`, timeout | Retry with backoff (Hasura's retry); the nightly reconciliation catches the rest |

## Order of the first migration

Cohorts (services before classes is nicer, not required), people, users, memberships,
assignments. `scripts/church-admin-import.ts` does exactly this from an export file:

```
CORE_URL=https://api.staging.example INTEGRATION_API_KEY=... \
  npx ts-node --transpile-only scripts/church-admin-import.ts export.json
```

`test/fixtures/church-admin-export.json` shows the file's shape (invented people). The script
does not send sacrament dates: send them after, with `PUT .../people/{ref}/sacraments`
(below). Then compare `GET /v1/integration/counts` with Church Admin, and run a
reconciliation: it must return no difference.

## Cohorts

`PUT /v1/integration/cohorts/{ref}`

```json
{ "name": "فصل رابعة ابتدائي", "kind": "class", "parent_ref": "svc-primary",
  "study_year": 4, "updated_at": "2026-11-21T09:00:00Z" }
```

`kind` is `service`, `class` or `group`. `study_year` (1-6 primary, 7-9 prep, 10-12 secondary,
13+ university) sets the stage of the members; a class without one takes its service's,
whichever of the two arrives first. Changing a cohort's `study_year` (or moving a class to
another service) moves its members, and those of the classes under it that take its year, to
that year's stage.

Answer: `{ "ref": "class-4a", "applied": true, "state": "active" }` (`archived` when deleted).

## People

`PUT /v1/integration/people/{ref}`

```json
{ "name": "مينا عادل فهيم", "gender": "male", "birth_date": "2015-03-14",
  "study_year": 4, "family_ref": "fam-1",
  "phones": { "self": [], "father": ["01012345678"], "mother": ["+201112345678"] },
  "updated_at": "2026-11-21T09:00:00Z" }
```

- Phones in any written form (Arabic digits, `+20`, `0020`); the Core keeps only their HMAC,
  for matching. Numbers that are not Egyptian mobiles are dropped.
- `address`, if sent, is accepted and dropped: addresses stay in Church Admin.
- `family_ref` joins brothers and sisters (sibling suggestions, twins).

Answer: `{ "person_ref": "5512", "applied": true, "state": "active" }`.

## Users

`PUT /v1/integration/users/{firebase uid}`, keyed by the **Firebase uid** (what the Core sees
in the ID token), not Church Admin's own user id.

```json
{ "person_ref": "900", "email": "servant@example.test", "state": "approved",
  "admin": false, "updated_at": "2026-11-21T09:00:00Z" }
```

`state` is `approved`, `pending` or `disabled`. Only `approved` can sign in to the Core; any
other state disables the account and ends its sessions (an access token already issued lives
out its 15 minutes). The email is not kept. `admin` (optional) is `true` when the user holds
Church Admin's admin permission. The Core keeps it; since 1 December 2026 it opens nothing (the
dashboard has its own users, S-106). Absent means `false`. Answer: `state` is `provisioned`, `waiting_for_person` (202) or
`disabled`.

## Memberships and assignments

`PUT /v1/integration/assignments/{ref}`: one endpoint, three kinds.

A makhdoum in a cohort (sets his stage program):

```json
{ "kind": "membership", "person_ref": "5512", "cohort_ref": "class-4a",
  "updated_at": "2026-11-21T09:00:00Z" }
```

A servant on a cohort (covers the classes under a service), limited by `scope`:

```json
{ "kind": "servant", "person_ref": "900", "cohort_ref": "class-4a",
  "scope": { "gender": "male", "study_year": null },
  "permissions": ["view", "set_rule"], "updated_at": "2026-11-21T09:00:00Z" }
```

`permissions`: `view` (follow progress), `set_rule` (change the rule and level),
`follow_servants` (the new permission: view the servants of the cohorts under it). A servant
assignment without `permissions` (or with an empty list) is accepted but grants nothing.

The priest's role (view and set the rule of everyone in the church), no cohort:

```json
{ "kind": "priest", "person_ref": "902", "updated_at": "2026-11-21T09:00:00Z" }
```

Answer: `state` is `active`, `removed` (with `deleted: true`), `waiting_for_person` or
`waiting_for_cohort` (both 202).

## Sacrament dates

`PUT /v1/integration/people/{ref}/sacraments` with every confession and communion date
Church Admin holds for the person (or only the new ones):

```json
{ "sacraments": [ { "kind": "confession", "date": "2026-11-20" }, { "kind": "communion", "date": "2026-11-22" } ] }
```

- **200** `{ "person_ref": "5512", "added": 1, "waiting": false }`: `added` counts the dates
  the Core did not have. Sending the same dates again adds nothing.
- **202** `{ "person_ref": "5512", "added": 0, "waiting": true }`: the person has not arrived
  yet. The dates are kept and recorded when `PUT .../people/{ref}` arrives; send them in any
  order.
- Dates recorded in the app reach you as `sacrament.recorded` (`docs/church-admin-events.md`)
  and are never sent back. Sacrament dates are not part of the nightly reconciliation: to
  recover dates missed while the Core was down, send the person's dates again.

## Nightly reconciliation

`POST /v1/integration/reconcile`, once per record kind (`person`, `user`, `cohort`,
`assignment`), in pages of up to 1000, all pages with the same client-made `run_id`:

```json
{ "run_id": "0193b1c2-0000-7000-8000-000000000001", "kind": "person",
  "items": [ { "ref": "5512", "updated_at": "2026-11-21T09:00:00Z" } ],
  "last_page": false }
```

Each page answers `missing` (never arrived) and `stale` (older in the Core): send those again.
The last page also answers `extra`: refs the Core holds that were not sent (deleted in Church
Admin without `deleted: true`?). A record you deleted with `deleted: true` is not `extra`
whether you send it or not. After resending, run the check again with
`"after_resend": true`; a difference left then raises an alert on the Core's side.

## Counts

`GET /v1/integration/counts` → `{ "people": 46, "users": 10, "cohorts": 11, "assignments": 47 }`
(memberships count as assignments). Records deleted with `deleted: true` are still counted
(archived in the Core), as Church Admin keeps what it deletes (owner, 30 November 2026).
