# Core → Church Admin: the `coreEvents` function

For whoever writes the one Cloud Function in Church Admin's Firebase project that receives
messages from the Core (design section 12). The Core holds no Church Admin credentials and
no device tokens: it only posts here. The other direction is in `docs/church-admin-sync.md`.

## The request

`POST <CHURCH_ADMIN_EVENTS_URL>` with a JSON body and three headers:

| Header | Value |
| --- | --- |
| `X-Core-Event-Id` | The message id, the same as `id` in the body |
| `X-Core-Timestamp` | Unix seconds when this attempt was sent |
| `X-Core-Signature` | `sha256=` + hex HMAC-SHA256 of `"<timestamp>.<raw body>"` with `CHURCH_ADMIN_EVENTS_SECRET` |

The body is always the same envelope:

```json
{
  "id": "evt_0193b1c2-5f7a-7c3e-9a10-6d2e8f4b1a20",
  "type": "push.send",
  "occurred_at": "2026-11-21T10:00:00.000Z",
  "data": { }
}
```

## What the function must do

1. **Verify the signature** on the raw body before parsing it, in constant time, and refuse a
   timestamp more than 5 minutes away from now (a replay). Answer `401` if either fails.
2. **Apply each `id` once.** The Core retries until it gets a 2xx, so the same message can
   arrive more than once (always with the same `id`). Keep the ids you applied (a small
   collection with a TTL of a few days is enough) and answer `200` to a repeat.
3. **Answer 2xx** when the message is applied (or ignored). Anything else, or no answer within
   10 seconds, is retried: after 5 s, 10 s, 20 s ... up to 8 attempts, then the Core gives up
   and raises an alert on its side.
4. **An unknown `type` is answered with `200` and ignored**, so the Core can add types
   without breaking anything.

```js
// Node, inside the HTTPS function. rawBody is the request body as received.
const crypto = require('crypto');
function verified(req, secret) {
  const ts = Number(req.get('X-Core-Timestamp'));
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret)
    .update(`${ts}.${req.rawBody.toString('utf8')}`).digest('hex');
  const given = String(req.get('X-Core-Signature') || '');
  return expected.length === given.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}
```

## Types

### `ping`

`data` is `{}`. Sent by `POST /v1/admin/integration/ping` to test the channel. Answer `200`.

### `sacrament.recorded`

A makhdoum or servant recorded a confession or communion in the app (dates that came from
Church Admin are never sent back). Only for a person you hold: nothing is sent about a profile
written in the app (`core:…`).

```json
{ "person_ref": "5512", "kind": "confession", "date": "2026-11-20" }
```

Record it in the person's confession or communion history, as if a servant had entered it.
The existing weekly confession reminder then covers it.

### `person.linked` and `person.unlinked`

The makhdoum activated the app: a guardian (or the makhdoum himself) linked an account to this
person's profile (design section 12, Part A step 6). `person.unlinked` follows when no
account opens the profile any more, so the person is no longer activated: a servant rejected
its only link, or the profile's data was deleted from the app (every link goes).

```json
{ "person_ref": "5512" }
```

Mark the person "activated" (or clear the mark) in Church Admin. Nothing else is sent: no
name, no account.

### `person.update_requested`

A person asked to change their data in the app and the class servant approved it (S-083,
owner 27 November 2026). The person is yours, so the Core does not change it: update your
record, and your next sync of the person (`PUT /v1/integration/people/{ref}`) brings the
change to the Core.

```json
{
  "person_ref": "5512",
  "request_id": "0193b1c2-5f7a-7c3e-9a10-6d2e8f4b1a20",
  "approved_by_uid": "k2Jd9sQx0aT1",
  "changes": { "study_year": 9, "father_phone": "+201112345678" }
}
```

`approved_by_uid` (S-109, asked by Church Admin's developer on 2 December 2026) is the Church
Admin Firebase uid of the servant who approved the request, as sent in
`PUT /v1/integration/users/{uid}`, or `null` when that user is no longer active in the Core.

`changes` holds only the fields asked for: `name`, `birth_date` (`YYYY-MM-DD`), `gender`
(`male` or `female`), `study_year` (1-18), `phone`, `father_phone`, `mother_phone` (Egyptian
mobiles as `+201XXXXXXXXX`; `null` clears the father's or the mother's). Apply it as if the
class servant had edited the person. A person you no longer hold: answer `200` and ignore it.

### `push.send`

A notification for servants or the priest in the Church Admin app. The Sunday digest, for
example:

```json
{
  "recipients": { "uids": ["k2Jd9sQx0aT1"] },
  "title": "متابعة الفصل",
  "body": "5 في فصولك محتاجين تشجيع، 2 عدّى عليهم أكتر من 30 يوم من غير تناول أو اعتراف",
  "code": "coreFollowUp",
  "params": { "count": 5, "sacraments_count": 2 }
}
```

The Sunday digest (`coreFollowUp`) has `params.count` (people who need encouragement) and,
when some are, `params.sacraments_count`: the people he follows whose last communion or last
confession is more than 30 days old (design section 8). It is sent when either is above 0. It
has no `cohort_id`. The body has one sentence per count above 0, joined by «، »:
«N في فصولك محتاجين تشجيع» and «N عدّى عليهم أكتر من 30 يوم من غير تناول أو اعتراف»
(placeholder texts, assumptions 123 and 208).

- `recipients` has `uids` (Firebase uids); send to their tokens in `users_fcm_tokens`.
  `recipients.permission` (a permission name such as `follow_servants`, meaning every user who
  holds it) is reserved: the Core does not send it yet. Accept it anyway.
- **Add `senderUID`** to the push data yourself (the fixed id that stands for the system):
  the app reads it as required.
- **Do not set a new value in the push's `type`**: the app converts `type` to an enum. The
  kind of alert travels in `code`. The app opens a screen by `code`; an unknown `code` opens
  the notifications list.
- Names of makhdoumeen never appear in the push text; the app shows them inside the screen.

Codes sent today:

| `code` | When | `params` |
| --- | --- | --- |
| `coreFollowUp` | The Sunday digest | `count`, and `sacraments_count` when above 0 |
| `coreLinkRequest` | A new link request in a cohort | `cohort_id` |
| `coreEditRequest` | A new edit request in a cohort (S-083) | `cohort_id` |
| `coreLevelUp`, `coreMedal`, `coreRuleChanged` | The servant's own notebook: a level, a medal, his rule changed | `profile_id`, `inbox_item_id` |
| `coreNotification` | Any other notification of the servant's own notebook (a reminder, for example) | `profile_id`, `inbox_item_id` |

Only `coreLinkRequest` and `coreEditRequest` carry `cohort_id`. It is the Core's id of the
cohort (a UUID, the `id` in `GET /v1/cohorts`), not Church Admin's `cohort_ref`.

## External projects (S-079)

Any other project registered as a `client_app` may receive events the same way: the same
envelope, headers, signature and retries, signed with its own `webhook_secret` and posted to
its own `webhook_url`, for the types listed in its `webhook_events`. Registering one is a row
in `client_app` (no code change). Types offered today, with all their data:

| Type | `data` |
| --- | --- |
| `level.up` | `{ "person_ref": "5512", "level": 2, "part": 1 }` |
| `medal.awarded` | `{ "person_ref": "5512", "medal_key": "streak_7", "awarded_on": "2026-11-21" }` |

Nothing else personal is sent: no name, no marks. Only people synced from Church Admin
(with a `person_ref`) produce these events; a profile written in the app (`core:…`) does not.
