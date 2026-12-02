# Khen Efi Core: the brief for Church Admin's backend

For the developer of Church Admin's backend (Hasura event triggers and Firebase Cloud
Functions). This page says what you receive, what you build, and what you send back. Every
call is documented in [church-admin.md](church-admin.md), Part B; the links below go there.

Khen Efi («خين اتفي») is the product's name; "the Core" is its backend.

**Changed on 2 December 2026, after your questions:**

- `person.update_requested` now carries `approved_by_uid`: the Firebase uid of the servant who
  approved the request ([B11](church-admin.md#b11-the-other-direction-the-coreevents-function)).
- The dashboard has its own users. Only the system owner adds them, from inside the dashboard,
  and Church Admin grants nothing. The `admin` field in `PUT /users/{uid}` is still accepted but
  opens nothing, so you may stop sending it.
- You do not need to store `person.linked` or `person.unlinked`. Still answer them `200` and
  ignore them, as for any type you do not use; otherwise the Core retries. The «مفعّل» mark in
  the class screens comes from the Core's `linked` field.

## You receive, in one private message

| What | What it is for |
| --- | --- |
| The staging base URL `https://139-99-105-53.sslip.io` (Swagger UI at `/docs`) | Every call below |
| The integration key | The header `X-Integration-Key` on every `/v1/integration/*` call |
| The `coreEvents` secret (48 characters) | Checking the signature of every message the Core sends you |

Keep both secrets in your backend's secrets (for example Firebase Functions secrets): never in
the app, the repository or a log. The Postman collection `church-admin.postman_collection.json`
has every call below with real recorded answers.

## 1. Send your records to the Core (the sync)

Every call is a `PUT` of the whole record with its `updated_at`: the time it last changed in
Church Admin, not the time you send it. Repeating a call is always safe
([B1](church-admin.md#b1-the-rules-of-the-sync)).

| Your record | Call | Details |
| --- | --- | --- |
| A service, class or group | `PUT /v1/integration/cohorts/{ref}` | [B2](church-admin.md#b2-cohorts) |
| A person | `PUT /v1/integration/people/{ref}` | [B3](church-admin.md#b3-people) |
| A user (servant, priest) | `PUT /v1/integration/users/{firebase uid}` | [B4](church-admin.md#b4-users) |
| A person in a class | `PUT /v1/integration/assignments/{ref}`, `kind: membership` | [B5](church-admin.md#b5-memberships-servant-assignments-and-the-priest) |
| A servant's assignment, the priest's role | `PUT /v1/integration/assignments/{ref}`, `kind: servant` or `priest` | [B5](church-admin.md#b5-memberships-servant-assignments-and-the-priest) |
| A confession or communion | `PUT /v1/integration/people/{ref}/sacraments` | [B6](church-admin.md#b6-confession-and-communion-dates) |

- **A deletion** is the same call with `deleted: true` and the deletion time as `updated_at`.
- **Retry** 429, 5xx and timeouts; never 401, 404 or 422
  ([B7](church-admin.md#b7-answers-and-retries)).

**The first time** ([B8](church-admin.md#b8-the-first-migration)): send everything that exists,
in this order: cohorts, people, users, memberships, servant assignments and the priest, then
the sacrament dates. `scripts/church-admin-import.ts` in the khen-efi-api repository does the
first five from an export file. Then compare `GET /v1/integration/counts` with your own counts
([B10](church-admin.md#b10-counts)) and run a reconciliation
([B9](church-admin.md#b9-the-nightly-reconciliation)): it must find no difference.

**One test servant early.** Sync one servant (the person, his user with `state: approved`, and
an assignment) before the rest, so the app developer can sign in. Until his user is synced,
Church Admin's sign-in answers 403 `user_not_provisioned`.

**After that:** one Hasura event trigger per table sends each change as it happens, and the
reconciliation runs every night ([B12](church-admin.md#b12-checklist-for-the-backend-developer)).

## 2. Build the `coreEvents` function

An HTTPS Cloud Function that the Core sends messages to
([B11](church-admin.md#b11-the-other-direction-the-coreevents-function)):

1. **Check the signature** on the raw body, in constant time: `X-Core-Signature` must be
   `sha256=` + the hex HMAC-SHA256 of `"<X-Core-Timestamp>.<raw body>"` with the `coreEvents`
   secret. Refuse a timestamp more than 5 minutes away. Answer 401 if either fails. B11 has the
   Node code.
2. **Apply each message once**, by its `X-Core-Event-Id`. Answer 200 to a repeat and to a
   `type` you do not know.
3. **Answer 2xx within 10 seconds.** Otherwise the Core retries, up to 8 times in about 11
   minutes.
4. **Handle the types:** `ping`, `sacrament.recorded`, `person.linked` and `person.unlinked`,
   `person.update_requested`, `push.send` (B11, "Types").

## 3. Send back to the Core team

1. **The function's URL on staging.** We put it on the server; then call
   `POST /v1/admin/integration/ping` with your integration key, and your function receives a
   `ping` (B8, step 4).
2. **"The first sync is done"**, so we check the counts together.

You are done when the checklist in [B12](church-admin.md#b12-checklist-for-the-backend-developer)
passes.

## A prompt for your AI assistant

Paste this with `church-admin.md` and this page:

```text
Read church-admin-backend.md, then Part B of church-admin.md (B1 to B12).
1. Sync our records to the Core staging API (https://139-99-105-53.sslip.io) with the header
   X-Integration-Key, read from an environment secret and never committed. First time: the
   order of B8 (cohorts, people, users, memberships, servant assignments and the priest,
   sacrament dates). Then one Hasura event trigger per table for every change, and the
   nightly reconciliation of B9.
2. Sync one test servant first: his person, his user with state "approved", an assignment.
3. Build the coreEvents Cloud Function of B11: verify X-Core-Signature (HMAC-SHA256 of
   "<X-Core-Timestamp>.<raw body>" with the coreEvents secret, from an environment secret),
   refuse timestamps more than 5 minutes off, apply each X-Core-Event-Id once, answer 2xx
   within 10 seconds, handle every type in B11. Deploy it to staging and print its URL.
4. Go through the B12 checklist and report what passes.
```
