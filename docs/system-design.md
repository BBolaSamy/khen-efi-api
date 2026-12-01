# Khen Efi: System Design

Version 1.9, 1 December 2026 (sections 7, 10, 11 and 18: the dashboard has its own users, system admins with an email and a password on the server, apart from Church Admin and Firebase; they see every church; owner). Version 1.8, 1 December 2026 (sections 5, 10, 11 and 18: the dashboard is built, `khen-efi-admin`; its numbers, users list and traffic come from a tenth module, `insights`, read-only, owner). Version 1.7, 1 December 2026 (section 15: every push is checked on the owner's machine first, `npm run pre-pr` and a pre-push hook; GitHub Actions holds the same checks, run by hand only to save the quota; releases stay on the owner's machine). Version 1.6, 27 November 2026 (section 7: a profile written from the class link, accepted by the class servant; section 9: the servant may see the person's birth date and numbers). Version 1.5, 27 November 2026 (section 8: the owner's tree rules, see "The tree" below). Version 1.4, 26 November 2026 (sections 4, 15, 19 and 20: CI and deploy run as scripts on the owner's machine, with no hosted CI and no registry; the secrets' one source is an encrypted file per environment). Version 1.3, 26 November 2026 (sections 4, 13 and 19: every reminder is a push and the Flutter client is generated; section 15: secrets). Version 1.2, 22 November 2026: the monthly restore drill runs by itself. This is the reference for every repository of the project.
Read the section you need; do not load the whole file for a small task.
The product is **Khen Efi** («خين اتفي», a Coptic word), named on 1 December 2026; until then its
working name was "Spiritual Core". The backend is Khen Efi Core, "the Core" in this document; the
technical names (`core_app`, `coreEvents`, the `core:` refs) stay. The Arabic original lives in the
team's design doc.

## 1. Summary and scope

Khen Efi Core is one backend with one database that owns the spiritual notebook and everything that grows from it: the personal rule, levels, the tree, the streak and medals. Two Flutter apps use it through one API.

| Component | Role | Status |
| --- | --- | --- |
| Khen Efi Core | Backend and database: identity and profiles, notebook, rule, levels, tree, streak, medals, follow-up, notifications | New |
| Makhdoum app | Sign-in, several profiles on one account, daily notebook, a design per stage | New |
| Church Admin | Stays on its own backend (Hasura, PostgreSQL, Firebase). The app also calls the Core for the servant's own notebook and for following his class | Exists, gets new screens |
| E3traf (the confession app) | Source of the rules and logic that move into the Core. The app itself does not change and stays independent | Exists |

Terms used in this document:

- **Makhdoum**: the person being served, a child, teenager or student.
- **Servant**: the person who serves a class. Servants use Church Admin.
- **Profile**: the owner of spiritual data. An **account** is what signs in. One account can open several profiles.
- **Cohort**: a class, a service or a group, as synced from Church Admin.
- **Stage**: primary, prep, secondary, university, servant. Each stage has its own program and its own design ("skin").

**Taken from E3traf:** the daily notebook, the spiritual rule with its versions, levels, the tree, the streak, medals and follow-up summaries.

**Not taken:** appointment booking and booking links, invitations in their current form, the library and the visitation map. The vault and self-examination stay on the device and never reach the Core. Agpeya and Bible texts are content inside the app.

## 2. Requirements

The system serves three groups from the same data: the makhdoum, the servant, and any project that integrates later.

### Functional

- **Makhdoum:** signs in, marks his notebook every day, sees his level, tree, streak and medals, and receives encouragement notifications.
- **Several profiles on one account:** a mother on her phone with two children in two different classes. Each profile sees its own data only. Nothing is shared between them.
- **Servant, inside Church Admin:** has his own notebook and sees the progress of the people he serves.
- **Whoever is responsible for the servant:** the priest or the service leader sees the servant's progress.
- **Stages:** primary, prep, secondary, university, servant. The design is completely different per stage; the core function is one.
- **Integration:** a new project reads and writes through the API, with no second copy of user data.

### Non-functional

| Requirement | What it means in practice |
| --- | --- |
| One source of truth | One database owned by the Core. Nothing else writes to it |
| Profile isolation | Enforced in the server and the database, not in the app |
| Privacy | Spiritual data, part of it about minors: as little personal data as possible, and a log of everyone who viewed someone else's data |
| Works offline | Marks are stored on the device and sent when the connection returns |
| The day | Starts and ends in Cairo time. The server is the reference |
| Growth | One church at first, ready for more without a redesign |

### Constraints

- The team works in Flutter for both apps, Firebase (Auth, Cloud Functions, FCM), and Hasura with PostgreSQL in Church Admin.
- E3traf's logic is written in TypeScript in Cloud Functions, with its data in Firestore.

## 3. System architecture

Every app enters through one door, the Core API, and only the Core reads and writes its database. Church Admin keeps its own backend and sends the Core a copy of people, classes and who serves whom. Figure 1 shows the whole system.

![Figure 1. System architecture: apps, Firebase projects, the Core server, Church Admin's backend, Cloudflare, and delivery.](diagrams/01-system-architecture.svg)

*Figure 1. System architecture: apps, Firebase projects, the Core server, Church Admin's backend, Cloudflare, and delivery.*

### Key choices

| Layer | Choice | Why |
| --- | --- | --- |
| Shape of the Core | Modular monolith: one service split into modules | Small team and one deployment, with clear boundaries that allow splitting later |
| Database | One PostgreSQL | Relations and follow-up reports, and the same technology as Church Admin |
| Backend language | TypeScript with NestJS | E3traf's logic is TypeScript, so it is moved, not rewritten |
| API | REST with OpenAPI, Swagger UI for documentation | One contract. Any new project integrates the same way |
| Sign-in | Firebase Auth as identity provider. The Core exchanges the token for its own session | Both apps already use it |
| Jobs | Cron inside the service and an outbox table on the same PostgreSQL | Enough for the expected size, without Kafka |
| Hosting | A VPS at OVHcloud, everything in Docker Compose | Lowest fixed cost, same setup on staging and production |

### Who talks to whom

| From | To | What | How |
| --- | --- | --- | --- |
| Makhdoum app | Core API | Sign-in, profiles, today's marks, progress, inbox | HTTPS REST with a Core session |
| Church Admin app | Core API | Servant's notebook, class summary, makhdoum summary, link requests | HTTPS REST with a Core session that carries follow-up permissions |
| Church Admin app | Church Admin backend | All its current work: people, classes, attendance | GraphQL on Hasura, as today |
| Church Admin backend | Core API | A copy of people, cohorts, users and assignments on every change | Integration API with a server key |
| Core API | Church Admin backend | Sacrament dates, push requests, later events | One Cloud Function, `coreEvents` |
| Both apps | Firebase Auth | Sign-in | Firebase SDK, each app on its own project |
| Core API | Firebase (makhdoum project) | Push to the makhdoum app | `firebase-admin` |
| Core API | PostgreSQL | All reads and writes | Internal connection on the same server |
| Core server | Cloudflare R2 | Encrypted backups | S3 API |

Three connections are absent on purpose: the makhdoum app never talks to Church Admin, the Core never writes to Church Admin's database, and no app connects to a database directly.

### What each component is responsible for

| Component | Responsible for | Not responsible for |
| --- | --- | --- |
| Makhdoum app (Flutter) | Showing the stage skin, switching profiles, entering marks, showing push notifications, keeping marks until the connection returns | Calculating level, tree or medals, or scheduling reminders |
| Church Admin app (Flutter) | New screens: My notebook, Class follow-up, Makhdoum summary, Link requests, Servants follow-up | Storing any spiritual data |
| Core (NestJS on a VPS) | Identity, rules, calculation, permissions, notifications, the API | Managing people, classes and attendance |
| Church Admin backend | Source of people, classes and assignments; sends them to the Core; delivers push to its own app | Reading spiritual data |
| PostgreSQL on the Core server | Storing all Core data with profile isolation | Being reachable by anything but the Core |
| Firebase Auth and FCM | Sign-in and push delivery | Storing spiritual data |

## 4. Tech stack and repositories

The backend is one NestJS service on a VPS, with PostgreSQL and Caddy in one Docker Compose file. The same file runs on staging, on production and on a developer's machine.

| Layer | Tool | Note for implementation |
| --- | --- | --- |
| Runtime | Node.js in a Docker container | One service with all modules, always on, no cold start |
| Framework | NestJS | Each module in the design is a `@Module` and exports one service |
| Contract and validation | `class-validator` with `@nestjs/swagger` | The OpenAPI contract and Swagger UI come from the DTOs |
| Server | OVHcloud VPS-1: 2 vCores, 4 GB RAM, 40 GB NVMe | Grows to VPS-2 or VPS-3 from the control panel, no migration |
| Database | PostgreSQL 18 in a container on the same server | Port not published to the internet, data on a volume |
| Database connection | A pool directly from NestJS | No external pooler. Migrations run as a temporary container before the new version starts |
| Reverse proxy and TLS | Caddy | Let's Encrypt certificate renewed automatically. The only open door: ports 80 and 443 |
| ORM and migrations | Prisma | RLS policies are SQL inside migration files. The per-request transaction is a client extension. The outbox query is a raw query |
| Jobs | `@nestjs/schedule` inside the service | Cron in `Africa/Cairo` time |
| Outbox | A worker inside the service, every 5 seconds | Picks events with `FOR UPDATE SKIP LOCKED`; failed ones are retried |
| Sign-in check | `firebase-admin` inside a guard | Accepts tokens from the makhdoum Firebase project and from Church Admin's project |
| Push | `firebase-admin` messaging | Service account key for the makhdoum project only. Church Admin's pushes are sent by a Cloud Function on their side |
| Secrets | One encrypted file per environment (`ansible-vault`), written to `.env` and `api.env` on the server | Written by Ansible with mode 600 |
| Backup | Daily `pg_dump` and WAL archiving to Cloudflare R2 | See section 16 |
| Skin assets | Cloudflare R2 | A bucket separate from backups. Artwork is downloaded on first use |
| Infrastructure as code | Terraform and Ansible | Terraform for servers, DNS and buckets. Ansible for the server itself |
| Tests | Jest | Unit tests for engine rules, integration tests on a real PostgreSQL |
| CI/CD | `npm run pre-pr` before every push, enforced by a pre-push hook; GitHub Actions holds the same checks, run by hand only (1 December 2026, to save the quota); releases are scripts on the owner's machine: `npm run release` (26 November 2026; was GitHub Actions and GitHub Container Registry) | The staging server builds the image from the commit's source; production receives the same image over SSH. No registry, and no secret on GitHub |
| Logs | Docker logs with rotation, Sentry for errors | Structured JSON with `request_id` and `profile_id` |

### Repositories

Three separate repositories, not a monorepo, because different people work on each part with different access. What ties them together is the OpenAPI contract, published as Swagger UI.

| Repository | Contains | Produces |
| --- | --- | --- |
| `khen-efi-infra` | Terraform, Ansible, Docker Compose | The servers and their setup |
| `khen-efi-api` | The NestJS service, schema and migrations | A Docker image, `openapi.json` and Swagger UI with every release |
| `makhdoum-app` | The Flutter app, `core_domain`, and the skins | The app, and the packages Church Admin pulls |

```
khen-efi-infra/
  terraform/                    # servers, DNS, buckets
  ansible/                      # server setup
  compose/                      # docker-compose.yml, Caddyfile

khen-efi-api/
  src/modules/identity/
  src/modules/programs/
  src/modules/notebook/
  src/modules/progress/
  src/modules/supervision/
  src/modules/notifications/
  src/modules/integration/      # Church Admin sync and outgoing events
  src/modules/features/         # feature catalog, settings, guard
  src/platform/                 # db, auth guard, outbox worker, jobs, logging
  db/                           # schema + migrations
  Dockerfile

makhdoum-app/
  lib/                          # app shell, navigation, profile switcher
  packages/core_domain/         # generated API client and models, state, offline queue
  packages/skin_primary/
  packages/skin_prep/
  packages/skin_secondary/
  packages/skin_university/
  packages/skin_servant/
```

- **The contract:** `khen-efi-api` publishes `openapi.json` and Swagger UI at `/docs` on staging. This is the reference for anyone integrating, and a Postman collection can be imported from it.
- **Breaking changes:** a CI check compares the new contract with the old one and rejects any removal or type change inside `/v1`. This protects released apps, which keep the client generated from the contract of their release.
- **Flutter calls (decided 26 November 2026):** generated from `openapi.json` into `core_domain` (models and calls) and used by both apps; there is no repository for the client. The generator runs against the `openapi.json` of a pinned `khen-efi-api` release, and the app's CI fails when the generated code differs from what is committed. What is not in the contract stays hand-written in `core_domain`: the offline queue, the session renewal and the `op_id` of each write. Every operation has an `operationId` and every body a named schema, so the generated names are stable.
- **The cost:** a change that touches both the API and the app is two pull requests.
- **Later:** the dashboard becomes a fourth repository, `core-admin`.

## 5. Inside the Core API

The Core is one service deployed as one unit and split into ten modules (the library added on 27 November 2026, insights on 1 December 2026, owner). Each module owns its tables and exports one service. A new feature is a new module of the same shape. Figure 2 shows the path of a request, the modules, and what happens after the commit.

![Figure 2. The application layer: the path of one request, the eight modules, the outbox and scheduled jobs.](diagrams/02-inside-core-api.svg)

*Figure 2. The application layer: the path of one request, the eight modules, the outbox and scheduled jobs.*

### Modules

| Module | Responsible for | Tables | Depends on | Events it emits |
| --- | --- | --- | --- | --- |
| `identity` | Accounts, sessions, profiles, matching and link requests, devices | `account`, `account_identity`, `device`, `profile`, `account_profile`, `link_request` | nothing | `profile.linked` |
| `programs` | Stages, program versions, enrolling a profile in a program | `program`, `program_version`, `enrollment` | `identity` | `enrollment.changed` |
| `notebook` | The rule and its versions, daily marks, confession and communion dates | `rule_version`, `day_log`, `mark_event`, `sacrament_event` | `identity`, `programs`, `progress` | `day.marked`, `sacrament.recorded` |
| `progress` | Streak, tree, levels, medals, nightly close | `progress`, `medal_def`, `medal_award` | `programs` | `day.closed`, `level.up`, `medal.awarded` |
| `supervision` | Services, classes and members, who follows whom, summaries, access log | `cohort`, `cohort_member`, `supervision`, `daily_summary`, `access_log` | `identity`, `progress` | none |
| `notifications` | Preferences, inbox, push, reminders | `notification_pref`, `inbox_item` | `identity` | none |
| `features` | Feature keys and switching them per scope | `feature`, `feature_setting`, `feature_change_log` | `programs`, `supervision` | `feature.changed` |
| `library` | The church library: books as Google Drive links (no file kept), for the whole church or chosen stages; each profile's reading | `library_book`, `library_reading` | `identity`, `programs`, `supervision` | `library.book_added` |
| `integration` | Sync from Church Admin, reconciliation, outgoing events | `sync_state`, `webhook_delivery` | all of the above | none |
| `insights` | The dashboard's reads: the church's numbers per day and its users list, aggregated from the other modules' services; the API's traffic per day | `request_count` | `identity`, `programs`, `notebook`, `progress`, `supervision` | none |

`platform` is not a module. It holds the transaction and row-level security, the auth guard, the outbox, the scheduler and logging, with two tables: `client_app` and `outbox`. Every module depends on it; it depends on none of them.

### Shape of a module

```
src/modules/notebook/
  notebook.module.ts
  index.ts            # the only file other modules may import
  api/                # controllers and DTOs
  application/        # NotebookService, the one exported service
  domain/             # pure rules: no NestJS, no database
  infra/              # repositories for this module's tables only
  events.ts           # events this module emits, with payload types
```

### Module rules

- **One direction inside a module:** controller, then service, then repository. A controller holds no logic and never calls a repository.
- **Rules live in `domain`:** plain functions with no NestJS and no database. E3traf's logic lands here and is covered by fast unit tests.
- **Tables:** a module never reads or writes another module's tables. If it needs data, it injects that module's service.
- **Imports:** only from another module's `index.ts`, in the direction of the "Depends on" column, with no cycles. A CI check rejects anything else.
- **Direct call:** when the result is needed in the same request and the same transaction. `notebook` calls `progress` to update the streak and the tree together with the mark.
- **Outbox event:** when the effect can wait a few seconds. Medals, summaries, notifications and outgoing events all work this way.
- **Who listens to what:** `progress` listens to `day.marked` for medals. `supervision` listens to `day.marked` and `day.closed` for summaries. `notifications` listens to `level.up`, `medal.awarded` and `profile.linked`. `integration` listens to `sacrament.recorded` and `profile.linked` and sends them to Church Admin.
- **Features:** each controller declares its feature key with a decorator from `platform`. The guard itself lives in `features` and is registered for the whole service, so no module depends on `features`.
- **Splitting later:** a module with these boundaries can move to its own service with its tables; direct calls to it become HTTP calls.

### Row-level security

Every request runs inside a transaction that starts with `SET LOCAL app.profile_id`. The value lives until the end of the transaction only, so it cannot leak to another request on the same pooled connection. The service connects with a role that does not own the tables (`core_app`), because the owner bypasses row-level security. Migrations use the owner role (`core_owner`).

The first task in the foundation work is a test that proves one profile cannot read another profile's data.

## 6. Main flows

Figure 3 shows the four flows that matter most, step by step. The colour of each step shows who performs it.

![Figure 3. Sign-in and session, a day in the notebook, linking a child to his record, and the sync between Church Admin and the Core.](diagrams/03-main-flows.svg)

*Figure 3. Sign-in and session, a day in the notebook, linking a child to his record, and the sync between Church Admin and the Core.*

### Scenarios

1. **A new makhdoum.** The servant adds him in Church Admin as usual. Church Admin's backend sends the person and his class to the Core, which creates a profile with his stage's program. The guardian installs the makhdoum app, signs in with Google or Apple, and enters the child's name, birth date and a phone number. The Core matches them against Church Admin's data, the account is linked to the profile, and the class servant reviews.
2. **An ordinary day.** A reminder shows the makhdoum's name. He opens the app and picks his profile; the app loads today from the Core. He marks an item; the mark is sent at once or kept on the device until the connection returns. The Core validates, calculates and returns the updated day: streak, tree and any new medal. At midnight the Core closes the day and promotes the level if the count is complete.
3. **The servant follows his class.** He opens Class follow-up in Church Admin. The app asks the Core for the class summary with the servant's session. The Core checks his assignment on that class, returns progress only, and logs the read. He can send encouragement to those who need it; the Core delivers it as a push to the makhdoum app.
4. **The servant and his own notebook.** He opens My notebook in Church Admin and marks exactly like a makhdoum, on the "servant" program. The priest or the service leader opens Servants follow-up and sees the progress of the servants under him.
5. **Moving to a new stage.** On 11 September Church Admin rolls the study year. Its backend sends the new classes to the Core. The Core opens the new stage's program for the profile, and the app switches skin on the next launch.

## 7. Identity and profiles

The account is what signs in. The profile owns the spiritual data. A join table sits between them, so one account can open several profiles, and one profile can be opened from more than one account. The mother signs in once and picks a profile, the way a streaming service does.

| Case | How it is represented |
| --- | --- |
| A mother and two children on one phone | One account linked to a profile per child, with the role "guardian" |
| The mother is also a servant | A third profile with the stage "servant", which she uses from Church Admin |
| The child grows up and gets his own phone | A new account is linked to the same profile after approval; all history stays with him |
| Father and mother follow the same child | Two accounts linked to the same profile |
| A makhdoum moves to a new stage | The same profile with a new stage; history is kept |

### Sign-in and session

The two apps are on two separate Firebase projects. The Core accepts both and gives each a Core session.

1. The app signs in with Firebase and gets an ID token.
2. The app sends it to `POST /v1/auth/exchange` together with the app's identifier.
3. The Core verifies the token against the right Firebase project and looks up the account by `(project, uid)` in `account_identity`.
4. The Core returns an access token valid for 15 minutes and a refresh token. They carry the account, the app and its scopes.
5. `GET /v1/profiles` returns the profiles the account may open and the features enabled for each.

| Item | Makhdoum app | Church Admin |
| --- | --- | --- |
| Firebase project | The makhdoum app's project | Church Admin's existing project |
| Sign-in method | Google or Apple | Email and password, as today |
| Account in the Core is created | On first sign-in | By the sync, before the first sign-in |
| Linking to a profile | By matching data, with servant review | Automatic, from the user-to-person link in Church Admin |
| Scopes | The account's profiles only | The servant's profile, and follow-up of the cohorts he is assigned to |

- **Servants are known in advance.** Church Admin's backend sends every approved user: his Firebase `uid`, the person he is linked to, and his assignments. A token with an unknown `uid` is refused with `403 user_not_provisioned`, even if the token itself is valid.
- **Permissions** come from the synced assignments, not from any claim in the token. When an assignment or approval is removed in Church Admin, the refresh is refused after the next sync.
- **A servant who is also a guardian** has a separate account in the makhdoum app. Accounts are not merged. If he wants his servant notebook in the makhdoum app, he takes a code from Church Admin and enters it there, so the same profile is linked to both accounts.
- **No SMS anywhere.** Sign-in is Google or Apple through Firebase Auth, and communication is push plus an in-app inbox. A child does not need a Google or Apple account: he is a profile under his guardian's account. If phone sign-in is wanted later, it is one more identity provider and nothing else changes.

- **The dashboard is apart (owner, 1 December 2026):** its users are system admins with an email and a password on the server, not Church Admin users and not Firebase users (section 10). Their sessions are the same Core sessions, for the client app `core-admin`.

### Linking a makhdoum to his record

There is no invite code per child. The guardian enters the child's data once on first sign-in, the Core matches it against Church Admin's data, and the class servant reviews. Matching runs once per link; after that everything goes by `person_ref`.

1. The guardian installs the app and signs in with Google or Apple.
2. He enters the child's name (three or four names), the birth date, and one phone number: the child's, the father's or the mother's.
3. The Core scores the entry against every unlinked person and takes the best.
4. High score: linked at once, provisionally, and the child starts his notebook immediately. Medium score: a pending request.
5. The class servant opens Link requests, sees what was typed next to what Church Admin holds, and approves one by one or uses "approve all" for high scores.
6. After the first child, the app offers his siblings from the same family in Church Admin.

| Score | Condition | What happens |
| --- | --- | --- |
| High | Phone and birth date match, at least two of the first three names match, and there is a single candidate | Linked at once, provisionally. The servant reviews with "approve all" |
| Medium | Either the phone or the birth date matches together with the name, or there is more than one candidate | A pending request until the servant chooses |
| Weak | Less than that | "We could not find you, talk to your servant". The servant links from the person's page |

The phone and the birth date decide; the name confirms. So one misspelt name out of three does not block the link.

**Normalization before comparing.** The same normalization is applied to what is typed and to what Church Admin holds.

| Difference | Normalized to | Example |
| --- | --- | --- |
| أ إ آ | ا | أنطون and انطون |
| ة | ه | سارة and ساره |
| ى and ئ | ي | مجدى and مجدي |
| ؤ | و | فؤاد and فواد |
| Standalone hamza, diacritics, tatweel | Removed | بهاء and بها |
| چ ڤ پ and Persian keyboard letters | ج ف ب, and Arabic ي and ك | چورچ and جورج |
| Extra spaces, compound names | One word | عبد المسيح and عبدالمسيح |
| Arabic digits, country prefix in phones | Latin digits and one format | +20, 0020 and 01 |

- **After normalization:** names are compared word by word in order: the child, then the father, then the grandfather. The fourth name is optional; three names against four count as a match.
- **Spelling mistakes:** one different letter, or two swapped letters, in a word of four letters or more counts as a match. Shorter words must match exactly.
- **Arabic only:** the name field accepts Arabic letters only.
- **Phones** are compared with the person's numbers and with the father's and mother's numbers in his family. The Core stores numbers as HMAC with a secret key, never as text.

**Twins** share the birth date, the parents' numbers and the father's and grandfather's names. The first name is the only difference, so in this case only, the first name decides.

| Case | What happens |
| --- | --- |
| The first name matches one of them exactly | Linked at once to that one |
| The first name has a mistake and is close to one only | Linked at once to that one, flagged "twin" for the servant |
| The first name is close to both | The app asks the guardian which one, showing the two names only |
| One twin is already linked | The app offers the other through the sibling suggestion |

- **Guarantee:** the typed number is not verified by SMS, so no link is final without servant review.
- **Provisional link:** the profile is empty at first link, so no spiritual data is exposed. If the servant rejects, the link is removed and the marks of that period are deleted. Any later link to a profile that already has data waits for approval.
- **Class link, optional:** if the guardian opens the app from a class link or QR code, the search is limited to that class and the score rises.
- **Protection:** rate limit on matching, a limited number of attempts per account, and the response never shows names other than what was typed, except in the twin question.
- **Before launch:** matching is tested on a copy of Church Admin's real names: how many people share a name and birth date, and how many lack a phone or a birth date.

### A profile written from the class link (the owner, 27 November 2026)

The app's join form lets the person write their own profile, the way the design of the app shows it: full name, boy or girl, birth date, school year, their own mobile, and optionally the father's and the mother's. It is sent from the class link only, and **it opens at once: the servant gave the link, and that is the approval** (the owner).

1. The person signs in (Google or Apple), opens the class link and fills the form. Guardians are optional: a person with their own phone joins alone (below the church's minimum school year, a guardian fills it).
2. The Core still searches Church Admin's people of that class, as above. On a high match whose profile nobody opens and that holds no data yet, the profile **continues that person** (history and `person_ref` kept). Anything else (medium, twins, a profile already opened or with data, no match) opens a **new profile** on its school year's stage: an unverified number never opens someone else's data.
3. Either way the profile is a member of the class at once, and the person sees it in `GET /v1/profiles` (and `GET /v1/profiles/join-requests` says approved).
4. A new profile has no Church Admin record: its `person_ref` is the Core's own (`core:…`), so every follow-up route works, and nothing is sent to Church Admin about it. The numbers it wrote are kept for its servants as optional contact details (the owner); Church Admin's numbers stay HMAC only.

### Basic data and where it comes from

The two systems are joined on `person_ref`, the person's id in Church Admin, never on the name. The name is only displayed, and it is updated in the Core by the sync when it changes in Church Admin.

| Data | Source | Who edits it |
| --- | --- | --- |
| Name, birth date, gender | Church Admin, through the sync | The servant, in Church Admin |
| Study year, class or meeting, church, study or work | Church Admin, through the sync | The servant, in Church Admin |
| Phone and extra numbers, address | Church Admin. The Core stores phones as HMAC for matching only; addresses stay in Church Admin | The servant, in Church Admin |
| Is a servant, and where he serves | Church Admin: from the user account and its assignments | Automatic |
| Photo, deacon, married and marriage date | The Core, if not present in Church Admin | The profile's owner, from the app |

Each piece of data has one source. What comes from Church Admin is read-only in the makhdoum app, with a "request a change" button that reaches the servant.

### Isolation

- The session holds `account_id`, and each request names the active profile. The server checks the join table on every request.
- Every data table has `profile_id`, and row-level security in PostgreSQL stops any query from leaving the profile, even if the code has a bug.
- An optional PIN per profile, for a teenager who wants privacy from siblings on the same phone.
- A child's profile is created under a guardian's account. The minimum study year for an independent account is a setting in the dashboard; the default is sixth primary.

## 8. The notebook engine and progress

There is one engine for all stages. The stage decides the items and the numbers; the engine decides how things are calculated.

### The path of a mark

1. The app sends a mark: profile, day, item, value and an `op_id`.
2. The server checks that the day is allowed and that the item is in that day's rule, and caps the value at its maximum.
3. It writes `day_log` and `mark_event` and calculates `complete`, in one transaction.
4. In the same transaction it updates the streak and the tree.
5. After the commit, the outbox worker handles the events within seconds: evaluates medals, updates the follow-up summary, cancels the item's reminder.
6. Nightly close at 00:00 Cairo time: closes the tree's day, promotes the level if the count is complete, writes the daily summary.

### Fixed in the engine, configured per stage

| Concept | Fixed in the engine | Configured per stage | Current values in E3traf |
| --- | --- | --- | --- |
| Rule | Versions with an effective date; a day takes the latest version before it. The class servant or the priest may set a personal rule | Default items and targets | Agpeya prayers, Bible reading, the Jesus Prayer, metanoias, fasts |
| Levels | Automatic promotion after a number of complete days; a follower may change it by hand | Level names and the items of each level. The number of levels is the same in every stage, so the level survives a stage change | 8 levels, each with 3 parts of 120 complete days |
| Streak | Marked days in a row | Which items count, and the celebration milestones | Milestones at day 5, 15, 25, then every 10 days |
| Tree | Growth stages, thirst by the hour, death and replanting; the stage changes only at the nightly close | Stages, days each lasts without water, thirst levels, artwork | The owner's rules of 27 November 2026 (replace the assumed ones): 30 stages in 8 shapes from "seed" (day 1) to "perennial tree" (day 730), each lasting 7 to 4 days without water; 15 thirst levels. Fruit is a stage, not a count |
| Medals | Only the server awards; a medal is never taken back | The list, conditions, names and artwork | About 140 medals in 4 grades |
| Complete day | One definition, on the server | Which items are "core" | All required prayers of the day plus Bible reading |

### The tree (the owner's rules, 27 November 2026)

- **Stages.** Thirty stages in eight shapes: seed (2 steps), sprout (3), seedling (3), young tree (3), leafy tree (4), big tree (5), fruiting tree (5), perennial tree (5). Each starts from a number of complete days on the current tree (1, 2, 3, 5, 7, 10 ... 730) and lasts a number of days without water: 7 for the first five, 6, then 5, then 4 from stage 12 on. The stage follows the complete days whose day has closed: it changes only at the nightly close, 00:00 Cairo. The first complete day plants a seed (stage 1) at once; a tree that died starts again on stage 1.
- **Thirst.** It starts when a day closes without being complete and is counted in hours. Level = floor(hours / (days it lasts x 24) x 14) + 1, from 1 (watered) to 15 (dead). It dies when the hours reach days it lasts x 24, which is always a midnight: the close of the missed day after its last day. The state's name goes by time: thirsty in the first 24 hours, "today is its last day" in the 24 hours before death, wilting in between. A complete day waters it at once, whatever the level.
- **The server decides.** Each response carries the stage, its shape and step, the days it lasts, the thirst level, state and hours, when thirst started and when it dies. The app draws them and never calculates.
- **Fruit and branches** are no more: fruit is a stage (fruiting tree). Their counts stay in the contract as 0. Tree medals moved to the same number of complete days (stages 9 and 16); the two fruit medals became stage medals (21 and 30).

### Fixes compared with E3traf's current behaviour

- **Past days:** E3traf shows them with today's rule. Here the API returns each day with the rule version that applied then.
- **Complete day:** in E3traf the app and the server calculate it in two ways. Here there is one definition on the server and the app only displays it.
- **Follow-up summary:** in E3traf it is calculated on level items only. Here it is calculated on each person's actual rule.
- **Offline:** E3traf rejects prayer and Bible marks without a connection. Here they are kept on the device and sent with an `op_id`; the server accepts them within a short grace period and recalculates progress.
- **Around midnight:** the app sends the day explicitly with every command, so nothing is applied to a day other than the one the user sees.

### Confession and communion

They are recorded as dates only. They do not count toward the complete day or the streak. Church Admin already records them per person, so the two systems exchange dates.

| Event | From the makhdoum app | From Church Admin |
| --- | --- | --- |
| Communion | The makhdoum marks "I attended the liturgy and received communion", for any day in the last 90 days | The servant records it with attendance |
| Confession | The makhdoum marks "I confessed today" | The servant updates the last confession in the person's data |

- **Storage:** `sacrament_event` holds the profile, the kind, the date and the source.
- **From Church Admin to the Core:** `PUT /v1/integration/people/{ref}/sacraments`.
- **From the Core to Church Admin:** a `sacrament.recorded` event to `coreEvents`, which records it on their side. The Core never writes to Church Admin's database.
- **No conflict:** each side adds dates, and "the last time" is the latest date on either side.
- **Privacy:** the servant sees the date only. There is no content about confession on the server.
- **Reminders:** the Sunday digest reminds the makhdoum if a week passed without communion, and on the first Sunday of the month if a month passed without confession. The servant's digest shows those past 30 days. These are E3traf's periods and can be set per stage.

### Moving between stages

Church Admin rolls the study year on 11 September. The sync tells the Core, which opens a new `enrollment` in the new stage's program. Everything stays with the makhdoum: the history of days, medals, streak, tree and level. Only the skin and the stage's items change.

### Moving the code

E3traf's logic lives in `tree.ts`, `law.ts`, `badges.ts` and `followup.ts`. Each moves to the `domain` folder of its module after being separated from Firestore, with tests on the same cases.

## 9. Follow-up, permissions and privacy

Follow-up is an explicit relation stored in the Core: who follows whom, with which permission. Its source is the assignments that already exist in Church Admin, so it is never defined twice.

| Who | Follows whom | Source of the permission in Church Admin |
| --- | --- | --- |
| Class servant | The makhdoumeen of his class | His assignment on the class or service, with its scope |
| Service leader | The servants and makhdoumeen of his service | A new permission inside his assignment: "follow servants' notebooks" |
| Priest | All servants and all makhdoumeen | His existing role in Church Admin |

| Who | Sees | Does not see |
| --- | --- | --- |
| The profile's owner | All his data, and the points board of his school year: first two names, points and where they come from, of everyone of that year who uses the app (owner, 30 November 2026) | Any other profile's data |
| The guardian on the same account | The child's profile in full | A profile protected by a PIN |
| A follower (servant, leader, priest) | Daily marks, level, streak, tree, medals, 7-day and monthly summary, last confession and communion dates | Personal writings, and anything kept on the device |
| An external project | What its scopes allow | Everything else |

A follower sees progress only, and the points boards of the school years of the people he follows (servants and the priest are on no board). Personal writings belong to the makhdoum alone. This differs from E3traf, where the confession father reads the penitent's writings.

- A servant's assignment on a service or class in Church Admin, with its scope (boys, girls, study year), becomes a `supervision` row in the Core on the same members.
- When the assignment is removed in Church Admin, the permission is removed in the Core at the next sync.
- "Follow servants' notebooks" is a separate permission. It is not inherited from "manage servants", because whoever manages accounts is not necessarily the one who follows spiritually.
- Every read of another person's data is written to `access_log`, and the profile's owner can see who follows him.
- The vault and self-examination never reach the server.
- Deleting a profile really deletes the spiritual data, and the app's text describes exactly what happens.

### Who sets the rule

By default a makhdoum's rule comes from his stage's program. The class servant and the priest can change it for one person, from Church Admin. The priest changes a servant's rule the same way.

| Who | Sets whose rule | Source of the permission |
| --- | --- | --- |
| Class servant | The makhdoumeen of his class | His assignment on the class |
| Priest | All servants and all makhdoumeen | His existing role in Church Admin |
| Service leader | Nobody; he views only | An assumption, changed on request |

- **Permission:** "set rule" is separate from viewing. It is stored on the `supervision` row and arrives with the sync.
- **Screen:** a "Rule" button on the makhdoum notebook screen and on Servants follow-up. `GET /v1/people/{ref}/rule` returns the current rule and the items the stage offers; `PUT /v1/people/{ref}/rule` saves the change.
- **What can be changed:** which of the stage's items apply, and the target for each weekday. Items from outside the stage cannot be added, so skins and medals keep working.
- **When it applies:** a change is a new `rule_version` starting today or on a later date. Past days stay calculated with the rule of their time.
- **If both change it:** the latest version is the one in force, and every version records who set it.
- **The owner of the rule** sees in his notebook who set it and since when, and receives a notification when it changes. Assumption: a makhdoum does not edit his own rule.
- **Level:** the same permission allows changing the level by hand.
- **Without the permission:** the Core returns `403`. Every change is written to `access_log`.

## 10. Features and the dashboard

Every feature has a key, and whether it is on is decided per service without a release. The foundation is built now with the first feature, the notebook. The dashboard itself comes later.

| Level | Example | Who changes it |
| --- | --- | --- |
| Church, the default | The notebook is on for everyone | System admin |
| Stage | "Servant": the notebook only, no competitions | System admin |
| Service | Prep service: notebook and competitions. Primary service: notebook only | System admin |

The most specific level wins: the service setting beats the stage, and the stage beats the church default.

### Built now

1. Table `feature`: the key, the name, and the lowest app version that supports it.
2. Table `feature_setting`: the scope (church, stage or service), the key, and on or off.
3. `GET /v1/profiles` returns, for each profile, the effective `features` list.
4. A guard in the backend: each module declares its key, and a call to a feature that is off for that profile returns `403 feature_disabled`.
5. The makhdoum app builds its tabs from that list and ignores any key it does not know.
6. Admin endpoints with their own scope: `GET /v1/admin/features` and `PUT /v1/admin/cohorts/{id}/features/{key}`. Until the dashboard exists they are called from a script.
7. A log of every change: who turned what on or off, and when.

### The dashboard (built 1 December 2026)

- A web app in the repository `khen-efi-admin` (the design's `core-admin`), Arabic and right to left, served by Caddy on each server under its own name. It is an ordinary client of the Core API, registered in `client_app` as `core-admin`.
- Beyond the switches and the settings it shows the church's numbers (counts only), its users list (name, stage, class, linked, last active day: each person shown is written to `access_log`) and the API's traffic per day (no IP, no user, kept 400 days). These reads live in the `insights` module (section 5).
- Sign-in (owner, 1 December 2026, replacing "a Church Admin account"): the dashboard is the system's own panel, not Church Admin's. Its users are system admins with an email and a password kept on the server (scrypt), in `system_admin`; Church Admin's admin permission does not open it, and no Firebase token does. The first owner gets an invite link from a command on the server; an owner invites and disables the others. A system admin sees every church and picks one.
- One screen at first: a table with services as rows and features as columns, a switch in each cell.
- It also holds general settings. The first is the minimum study year for an independent account.

### Rules

- Turning a feature off deletes nothing. Its data is kept and returns when it is turned on again.
- A feature that is off sends no notifications and is shown neither to the makhdoum nor to the service's servants.
- Each makhdoum belongs to one service, so his features are his service's features.
- The "servant" stage has the notebook only, as a setting, not as code. Any approved servant has a notebook even if he has no class.
- Only the system admin or the developers switch features. A service asks, and they enable.
- A new feature has screens in every skin it will run on.
- `program_version` decides the notebook's rules and items. Features decide what is available at all.

## 11. The API

There is one API for all clients. The difference between them is scopes only.

| Group | Examples | Used by |
| --- | --- | --- |
| Auth | `POST /v1/auth/exchange`, `POST /v1/auth/refresh` | All |
| Profiles | `GET /v1/profiles`, `POST /v1/profiles/join`, `POST /v1/profiles/claim` | Makhdoum app |
| Programs | `GET /v1/programs/{id}` | All |
| Notebook | `GET /v1/profiles/{id}/days/{day}`, `POST /v1/profiles/{id}/days/{day}/marks`, `POST /v1/profiles/{id}/sacraments` | Both apps |
| Progress | `GET /v1/profiles/{id}/progress`, `GET /v1/profiles/{id}/medals` | Both apps |
| Rule | `GET /v1/profiles/{id}/rule`, `GET` and `PUT /v1/people/{ref}/rule` | The owner reads his rule; a follower with the "set rule" permission changes it |
| Supervision | `GET /v1/cohorts`, `GET /v1/cohorts/{id}/summary`, `GET /v1/people/{ref}/summary`, `GET /v1/people/{ref}/days/{day}`, `GET /v1/cohorts/{id}/link-requests`, `POST /v1/link-requests/{id}/approve`, `POST /v1/cohorts/{id}/invite` | Church Admin |
| Notifications | `POST /v1/devices`, `GET /v1/profiles/{id}/inbox`, `PUT /v1/profiles/{id}/notification-prefs` | Makhdoum app (devices); both apps (inbox) |
| Integration | `PUT /v1/integration/people/{ref}`, `PUT /v1/integration/users/{uid}`, `PUT /v1/integration/cohorts/{ref}`, `PUT /v1/integration/assignments/{ref}`, `PUT /v1/integration/people/{ref}/sacraments`, `POST /v1/integration/reconcile` | Church Admin's backend only |
| Admin | `POST /v1/admin/auth/sign-in`, `POST /v1/admin/auth/accept-invite`, `GET /v1/admin/me`, `GET /v1/admin/admins`, `POST /v1/admin/invites`, `GET /v1/admin/churches`, `GET /v1/admin/features`, `PUT /v1/admin/cohorts/{id}/features/{key}`, `GET /v1/admin/stats`, `GET /v1/admin/people`, `GET /v1/admin/traffic`, `POST /v1/admin/church-admin/ping` | The dashboard (`khen-efi-admin`) |

### Rules of the API

- The contract is OpenAPI, published as Swagger UI. A breaking change goes to `/v2`.
- Every write carries an `op_id`. Sending it again does not repeat the effect.
- The response for one day holds everything the screen needs: the items of the rule in force, the marks, and the progress state. The app calculates no rules.
- Every client is registered in `client_app` with scopes. A new project is a new row, with no change in the Core.
- The JSON shapes below are proposals. The final contract comes from the OpenAPI file.

The day response, which is also the response to a mark:

```json
{
  "day": "2026-11-16",
  "editable": true,
  "items": [
    { "key": "prayer_prime", "type": "check", "target": 1, "value": 1, "core": true },
    { "key": "bible", "type": "count", "target": 2, "value": 0, "core": true },
    { "key": "metanoia", "type": "count", "target": 12, "value": 0, "core": false }
  ],
  "complete": false,
  "progress": {
    "streak": 12, "level": 2, "part": 1,
    "complete_days": 47, "days_needed": 120,
    "tree": { "stage": 3, "thirsty": false }
  }
}
```

The makhdoum summary, as a follower sees it:

```json
{
  "person_ref": "5512",
  "linked": true,
  "stage": "primary",
  "level": 1, "part": 2,
  "streak": 9, "longest_streak": 21,
  "tree": { "stage": 3, "thirsty": false },
  "complete_days_7d": 5, "complete_days_30d": 19,
  "medals": 7,
  "last_confession": "2026-10-30",
  "last_communion": "2026-11-15",
  "needs_encouragement": false
}
```

## 12. Church Admin integration

Church Admin is the source of people and classes. The Core is the source of spiritual data. The two systems are on two different Firebase projects and two different databases, and they talk over a two-way channel with one door in each direction.

| Direction | The door | What passes through |
| --- | --- | --- |
| Church Admin to Core | The Integration API in the Core, with a server key | People, users, cohorts, assignments, sacrament dates, nightly reconciliation |
| Core to Church Admin | One Cloud Function named `coreEvents` in Church Admin's Firebase project | Sacrament dates, push requests, and any event added later |

### person_ref and sync guarantees

Everything is joined on `person_ref`, the person's `id` in Church Admin's own database. Church Admin stores no Core identifier. The Core turns a `person_ref` into a profile.

| Case | What happens |
| --- | --- |
| A new person in Church Admin | The trigger sends him with `PUT /v1/integration/people/{ref}`, and the Core creates a profile that holds the `person_ref` |
| The same person is sent twice | The PUT updates the same profile and never duplicates it: a unique constraint on `(tenant_id, person_ref)` |
| The Core is down at send time | Hasura retries, and the nightly reconciliation picks up what was missed |
| A membership or assignment arrives before its person | It is kept pending and activated when the person arrives |
| The servant opens a makhdoum who has not reached the Core yet | `404 person_not_synced`; the screen shows "still being prepared" instead of wrong data |
| A person is deleted or merged with another | The profile is archived or merged. Spiritual data is not deleted automatically |

- **Nightly reconciliation:** Church Admin's backend sends `POST /v1/integration/reconcile` with every id and its last-modified time. The Core answers with what is missing or stale, and those are sent again.
- **Monitoring:** an alert if a difference remains between the two systems after reconciliation.
- **Spiritual data is not copied.** The notebook and progress exist in the Core only, and Church Admin reads them on demand. What is copied is people, cohorts and assignments.

### Events from the Core: coreEvents

Every message from the Core has the same envelope:

```json
{
  "id": "evt_01JD8K2M",
  "type": "push.send",
  "occurred_at": "2026-11-21T10:00:00Z",
  "data": {
    "recipients": { "uids": ["<firebase uid>"] },
    "title": "Class follow-up",
    "body": "5 in your class need encouragement",
    "code": "coreFollowUp",
    "params": { "cohort_id": "c_12" }
  }
}
```

- **First types:** `sacrament.recorded`, `push.send`, and `ping` for testing. An unknown type is answered with 200 and ignored, so the Core can add types without breaking anything.
- **Push is generic.** Recipients are given by `uids` or by a permission name. The function reads the device tokens from Church Admin's own `users_fcm_tokens` table and sends. A new notification from the Core is a new `code` only, with no change to the function.
- **The app** opens a screen according to `code`. An unknown `code` opens the notifications list, so older app versions do not break.
- **Security:** an HMAC-SHA256 signature of the body with a shared secret, plus a timestamp. The `id` prevents the same message from being applied twice.
- **Delivery:** the request leaves from the outbox and is retried on failure. Every attempt is recorded in the Core (`webhook_delivery`).
- **Two conditions from Church Admin's code:** `senderUID` must be present in the push data (a fixed id that stands for the system), because the app reads it as required. And `type` must not carry a new value, because the app converts it to an enum; the kind of alert goes in `code`.
- **The Core holds no Church Admin credentials** and stores none of its device tokens.

What goes through the channel and what does not:

| Item | Path |
| --- | --- |
| Any alert for a servant or the priest in the Church Admin app, including the servant's own reading reminder | Through `coreEvents`, as `push.send` |
| A makhdoum's reminders and notifications | From the Core straight to the makhdoum app's Firebase project. Church Admin is not involved |
| Notebook details | Not sent. The app asks the Core API when the servant opens the screen; the push is only a nudge |
| Personal writings | Never leave the makhdoum's own view |

Church Admin already has local reminders on the device (confession, liturgy, attendance, visits, birthdays). The confession reminder runs weekly on the confession history. Dates coming from the Core are recorded in that same history, so the existing reminder covers them with no new push. What Church Admin cannot know is anything about reading or the notebook; those alerts come from the Core, as a digest ("5 in your class need encouragement") with names shown inside the app, not on the lock screen.

### Implementation guide: Part A, the backend (Hasura and Cloud Functions)

1. Add two secrets per environment: the Core's address and the Integration API key. Add the shared secret for `coreEvents`.
2. One Cloud Function receives Hasura events and calls the Integration API. Every call is a PUT with the full record, so repeating it is safe.
3. Event triggers on the tables below, with retries on.
4. A first-migration script that sends everything that exists through the same endpoints, in this order: services and classes, people, users, memberships, assignments.
5. A nightly reconciliation function.
6. The `coreEvents` function: records sacrament dates, marks a person "activated" when linked, and sends pushes on request.
7. A new permission inside the assignment, "follow servants' notebooks", sent with the assignment in the sync.

| Event in Church Admin | Call on the Core | Sends |
| --- | --- | --- |
| A person is added or edited | `PUT /v1/integration/people/{ref}` | Name, gender, birth date, study year, family, numbers of the person, father and mother |
| A user is approved, edited or disabled | `PUT /v1/integration/users/{uid}` | The Firebase `uid`, the linked person, email, approval state |
| A service, class or group | `PUT /v1/integration/cohorts/{ref}` | Name, kind, parent service, study year |
| A person's membership, or a servant's assignment | `PUT /v1/integration/assignments/{ref}` | Who, on what, scope, permissions |
| A confession or communion is recorded | `PUT /v1/integration/people/{ref}/sacraments` | Kind and date |
| Every night | `POST /v1/integration/reconcile` | All ids and last-modified times |

Church Admin keys its users by its own id and keeps the Firebase id next to it. The sync function sends the Firebase `uid`, which is what the Core sees in the ID token.

### Part B, the app session

1. Add the packages `core_domain` and `skin_servant` as a git dependency from the makhdoum app's repository, pinned to a tag.
2. After a successful Firebase sign-in and after the "account approved" check: `getIdToken()`, then `POST /v1/auth/exchange`.
3. Keep the access token and refresh token in secure storage.
4. An interceptor adds `Authorization: Bearer` to every request. On `401 token_expired` it calls `POST /v1/auth/refresh`; if that fails it repeats the exchange without the servant noticing.
5. The FCM token stays registered in Church Admin as today (`registerFCMToken`). Nothing is registered with the Core.
6. `GET /v1/profiles` and `GET /v1/cohorts` once at start: the first returns the servant's profile, the second the cohorts he may follow.
7. `GET /v1/programs/{id}` for the "servant" program, cached with ETag.
8. On sign-out: delete the tokens.

If the exchange returns `403 user_not_provisioned`, or the Core is down, the new screens show "your account is still being prepared" and the rest of Church Admin works as usual. Church Admin never stops because of the Core.

### Part C, the screens

| Screen | Where | Calls |
| --- | --- | --- |
| My notebook | A new tab on the home screen | `GET` and `POST` on the profile's days, `progress`, `medals`, `sacraments` |
| Class follow-up | From the class or service page | `GET /v1/cohorts/{id}/summary` |
| Makhdoum notebook | A "Notebook" button on the person's page | `GET /v1/people/{ref}/summary` and `GET /v1/people/{ref}/days/{day}` |
| Link requests | From the class page, with a counter | `GET /v1/cohorts/{id}/link-requests` and `POST /v1/link-requests/{id}/approve` |
| Servants follow-up | For the priest or the service leader only | `GET /v1/cohorts/{id}/summary` on the service's servants |
| Rule | A button on the makhdoum notebook and on Servants follow-up, for the servant and the priest | `GET` and `PUT /v1/people/{ref}/rule` |

**My notebook, step by step**

1. Opening the tab: `GET /v1/profiles/{id}/days/{day}` with today's date. The whole screen is drawn from this response.
2. Marking an item: `POST /v1/profiles/{id}/days/{day}/marks` with `op_id`, `item` and `value`. The response is the same day shape, updated.
3. Offline: the request waits in a queue on the device and the screen updates at once. When the connection returns it is sent with the same `op_id`, so it is never counted twice.
4. Recording confession or communion: `POST /v1/profiles/{id}/sacraments` with the kind and the date.
5. A past day: the same call with its date; the response has `editable: false`.
6. Tree, levels and medals: `GET /v1/profiles/{id}/progress` and `GET /v1/profiles/{id}/medals`.

**Following makhdoumeen, step by step**

1. Class page: `GET /v1/cohorts/{id}/summary` returns, for each member, whether he marked today, his complete days in the last 7, his streak, his level, and whether he needs encouragement.
2. Person page, "Notebook" button: `GET /v1/people/{ref}/summary`, where `ref` is the person's id in Church Admin.
3. If the response has `linked: false`, the screen shows "has not activated the app yet".
4. A specific day: `GET /v1/people/{ref}/days/{day}`, read-only. A servant never marks on behalf of a makhdoum.
5. The "Notebook" button appears only for the cohorts returned by `GET /v1/cohorts`. A call about a makhdoum outside the servant's assignment returns `403`.

Name, class and photo are already in Church Admin. The Core returns the spiritual part only, and the screen joins the two.

### Order of delivery and testing on staging

| # | Delivered | Done when |
| --- | --- | --- |
| 1 | Sync and first migration | The number of people, cohorts and users in the Core equals Church Admin, and reconciliation returns zero differences |
| 2 | App session | A servant signs in and gets a profile with the stage "servant" and his cohorts |
| 3 | My notebook | The servant marks his day, and an offline mark arrives later exactly once |
| 4 | Linking and link requests | A guardian signs up in the makhdoum app and the child shows "activated" for his servant. The twin case is tested |
| 5 | Class follow-up and makhdoum notebook | A servant sees his class only; a servant of another class gets `403` |
| 6 | Servants follow-up | The priest sees the servants, and a servant sees that the priest follows him |
| 7 | Setting the rule | A servant changes the rule of a makhdoum in his class and it applies from the chosen day; a servant of another class gets `403`; the priest changes a servant's rule |

## 13. Notifications

Every notification is addressed to a profile, not to a device. The Core knows the devices from the profile's accounts, and puts the owner's name at the start of the text.

- **On a phone with several profiles:** the notification shows its owner's name, and tapping it opens the app on that profile. On Android each profile has its own notification group.
- **One kind, push (decided 26 November 2026):** every notification is a push from the server, the reminders at prayer times included. Nothing is scheduled on the device. Local notifications proved unreliable on Android (exact alarms need a permission since Android 12 and are refused by default since Android 14, some brands drop scheduled alarms, and a restart loses them), and a push lets the server skip an item that is already done.
- **Item reminders:** each item of the rule has a reminder time, a whole hour in Cairo: the stage's default in `program_version`, which the profile may move or turn off (`GET` and `PUT /v1/profiles/{id}/item-reminders`). Every hour the server sends one push per profile for the items of today's rule still below their target whose time has come.
- **Texts:** templates per stage, so the tone for primary differs from university. E3traf's rule stays: the text never blames and never speaks of loss.
- **Preferences:** per profile, on or off per kind, with its times; per item for the item reminders.
- **Inbox:** every notification is written to `inbox_item` before sending, so it appears in the app even if the push never arrives.
- **For the servant:** a weekly digest of those who need encouragement, and a group message from the summary screen.

| Time, Cairo | Job | Effect |
| --- | --- | --- |
| 00:00 daily | Nightly close | Closes the tree's day, promotes levels, writes the daily summary |
| Every hour | Item reminders | A notification for the items still unfinished whose reminder time has come |
| Every hour | Fasting reminders | On a Wednesday or Friday fast, the eve of each big fast and Lent's stations, one notification at the profile's hour (07:00 by default); the Coptic calendar is calculated on the server (added 27 November 2026, owner) |
| 20:00 daily | Tree reminder | A notification to whoever is on the tree's last day and has not marked today |
| Sunday 12:00 | Follow-up digest | A notification to the servant about who needs encouragement |

These are E3traf's current times and can be changed in settings.

### Delivery

- **Service:** FCM for Android and iOS, at no cost. For the makhdoum app the Core sends with `firebase-admin`. For Church Admin the push is sent by `coreEvents` on their side, at the Core's request.
- **Usual case:** a notification arrives within seconds on a phone that is online.
- **Android in Doze:** a normal-priority message is delayed until the phone wakes. Anything the user should see is sent with high priority.
- **Phones that kill background apps:** some Android brands stop the app in the background, so push is late or missing. This is to be tested on the phones common among users.
- **Therefore:** every notification is in the inbox even if the push is lost, and it is sent with high priority. The cost of push-only reminders: a phone with no connection at the reminder's hour gets it when the connection returns, or not at all. This is accepted against the failures of local alarms on Android.

## 14. App structure: one app, several skins

There is one makhdoum app. The design changes at run time according to the active profile's stage. The mother with children in two stages forces this choice: with one app per stage she would need two apps and two sign-ins.

| Layer | Shared by all stages | Different per stage |
| --- | --- | --- |
| Server | The engine, the API, the database | `program_version`: items, levels, thresholds, notification texts |
| App logic | API client, state, offline queue, navigation, profile switching | Nothing |
| App interface | Screen contracts: home, notebook, tree, levels, medals | A complete skin: layout, colours, fonts, tree and medal artwork, tone of text |

| Layer | Package | Holds | Has UI? |
| --- | --- | --- | --- |
| Logic | `core_domain` | API calls, state, offline queue, session renewal | No |
| Interface | `skin_servant` and the other skins | Screens and widgets: notebook, streak, tree, medals | Yes |

- The makhdoum app picks the skin by stage. Each skin's artwork is downloaded on first use to keep the app small.
- Church Admin adds `core_domain` and `skin_servant` only. What it gets ready-made is the servant notebook screens. Follow-up screens are written in Church Admin in its own style and call the API through `core_domain`.

| Change | Made in | Reaches Church Admin? |
| --- | --- | --- |
| Servant notebook screens, or shared logic | `skin_servant` or `core_domain` in the makhdoum repository | After a new tag and raising its number in Church Admin |
| Skins of other stages | The makhdoum repository | No, it does not use them |
| Follow-up and link-request screens | Church Admin's repository | They live there |
| Notebook rules, levels, turning a feature on or off | The backend or the dashboard | At once, with no app release |

The packages move to their own repository only if someone outside the team starts working on Church Admin. Today it is the same team.

## 15. Infrastructure and environments

Staging and production are two identical VPS servers at OVHcloud, each running the same Docker Compose file. Staging is ordered now. Production is defined in Terraform from the first day and ordered before launch.

| Item | Staging | Production |
| --- | --- | --- |
| Server | OVHcloud VPS-1: 2 vCores, 4 GB, 40 GB NVMe | Same plan at first, grows with load |
| State | Ordered now | Defined in Terraform, ordered before launch |
| Data | Fake data only | Real data |
| Address | `api.staging.<domain>` | `api.<domain>` |
| Firebase | A test Firebase project | The real Firebase projects |
| Backup | Daily `pg_dump`, kept 7 days | Daily `pg_dump` and WAL archiving |
| Secrets | `secrets.staging.yml`, encrypted | `secrets.production.yml`, encrypted, its own values and keys |
| Deploy | `npm run release -- staging`: the tip of `staging`, once every check passes on it | `npm run release -- production`: what `main` holds, with typed approval |

### What runs on each server

| Container | Role | Note |
| --- | --- | --- |
| `caddy` | Reverse proxy and TLS | The only one with open ports: 80 and 443 |
| `api` | The NestJS service: API, jobs and outbox worker | The same image on staging and production |
| `postgres` | PostgreSQL 18 | Internal network only, data on a volume |
| `backup` | Scheduled `pg_dump` and upload to R2 | Sends a heartbeat after each successful backup |

The server itself: Ubuntu 24.04, SSH by key only, a firewall that allows 22, 80 and 443, automatic security updates.

### Infrastructure as code

| Layer | Tool | Defines |
| --- | --- | --- |
| What exists | Terraform | The two servers, DNS records, backup and skin buckets |
| Server setup | Ansible | Users, SSH, firewall, Docker, automatic updates |
| What runs | Docker Compose | The four containers and their settings |

```
khen-efi-infra/
  terraform/
    modules/core-server/     # ovh_vps + DNS record + backup bucket
    envs/staging/            # applied now
    envs/production/         # written now, applied before launch
  ansible/
    site.yml                 # users, SSH, firewall, Docker, auto-updates
    inventory/               # staging, production
  compose/
    docker-compose.yml       # caddy, api, postgres, backup
    Caddyfile
```

- One module; staging and production are different values for it.
- Terraform state lives in a private R2 bucket, one state per environment.
- An OVHcloud VPS is a monthly subscription, so the first `apply` is a real purchase.
- If an `apply` fails after the order was placed, the fix is `terraform untaint` or `import`, never a second `apply` that orders another server.
- Firebase projects are created by hand once and documented in the README. They stay outside Terraform.
- Terraform is run by hand. Its OVHcloud and Cloudflare keys never enter the pipeline.

### Monthly cost

| Item | Cost |
| --- | --- |
| Staging server | From $4.54 |
| Production server | From $4.54, after launch |
| Cloudflare R2 for backups and skins | Free up to 10 GB, then $0.015 per GB |
| FCM | Free |
| Firebase Auth with Google and Apple | Within the free tier as far as known; to be confirmed on the pricing page |
| SMS | None: removed from the design |
| Domain | About $10 to $15 a year, an estimate |
| Total | About $5 now, about $9 after launch |

The VPS price is the "from" price on OVHcloud's page, which does not break it down by commitment length. The final price is checked on the order page.

### Secrets

- All secrets of an environment are in one file, `khen-efi-infra/ansible/secrets.<env>.yml`, encrypted with `ansible-vault` and never in git: the one source (26 November 2026; GitHub Environments were planned and dropped with the hosted CI). The vault password is in the owner's password manager. Ansible writes the secrets to `.env` and `api.env` on the server, with mode 600, readable by the deploy user and root only. A release never carries secrets.
- **A secrets service (for example Infisical) was considered on 26 November 2026 and not taken now.** On one server it cannot remove the secrets from the machine: the service needs its own credential there, and Docker keeps each container's environment on disk in plain text. Whoever is root on the server reads them in every case, and already reads the database. What it would add is central management, rotation and an audit of reads, at the cost of one more service the API depends on. It is worth taking when there are several servers or several people with access. Until then, secrets are rotated by the steps in `khen-efi-infra`'s README.
- The secrets are: database passwords, the service account key of the makhdoum Firebase project, the Integration API key, the shared secret with Church Admin's `coreEvents`, R2 keys, and the backup encryption key.
- The backup encryption key has a second copy outside the repositories and the server, held by two people. Without it no backup can be opened.

### Pipeline and branches

Deploy runs as scripts on the owner's machine (decided 26 November 2026, when the hosted CI's free minutes ran out), and there is no image registry. Since 1 December 2026 the repositories are on GitHub. Every check runs on the owner's machine before a push: `npm run pre-pr` (`scripts/check.sh` via `scripts/pre-pr.sh` in `khen-efi-infra`) records the files it passed, and a pre-push hook refuses a commit whose files did not pass (`git push --no-verify` is the emergency exit). GitHub Actions holds the same checks (`.github/workflows/ci.yml` with an image build, `checks.yml`), run by hand only, so no quota is spent on what a laptop can do (the owner's rule, for every project). The workflows hold no secret and deploy nothing.

1. **Before a merge into `staging`:** `npm run ci` runs every check: lint, type check, unit, integration and end-to-end tests, module boundaries, the OpenAPI and breaking-change checks, and the migrations against the schema. It starts the local database and the Auth Emulator if needed. A change is merged only when it passes.
2. **Release to staging (`npm run release -- staging`):** the same checks again on a clean checkout of the tip of `staging`, with the contract compared against the commit staging runs now. Then the commit's source goes over SSH to the staging server, which builds the image there (`core-api:<sha>`), so the owner's machine needs no Docker.
3. **Deploy on the server** (`khen-efi-infra`'s `compose/release/release.sh`): migrations as a one-off container, then `api` switches to the new image and must answer `/health` with the new version and the database up. If either fails, the previous image runs again. Caddy holds requests for the seconds this takes.
4. **Release to production (`npm run release -- production`):** only code already released on staging: the script finds the staging release whose code is exactly `main`'s, asks the owner to type `production`, and copies that same image from staging to production through the owner's machine. No rebuild.
5. **Rollback (`npm run release -- rollback <env> <sha>`):** deploy an earlier image; each server keeps the last five. Migrations are written to stay compatible with the previous release (add before remove), so rolling back needs no database rollback.

`npm run pipeline` runs the whole chain short of a release: `khen-efi-infra`'s checks (missing tools run in containers), every backend check, the end-to-end journey recorded into the Postman collection, the image build for linux/amd64, and a zip for the app developers (collection, environments, guide, `openapi.json`).

The cost: checks and releases depend on the owner's machine. The pre-push hook stops a push that skipped the checks, and the release itself re-runs every check, so untested code never reaches a server.

Daily work is pull requests into `staging`, which is the default branch of `khen-efi-api`. `main` is production and receives merges from `staging` only. An urgent production fix goes into `staging` first and is then merged into `main`, so the two branches never drift apart.

### Jobs, local run, monitoring

- Jobs run inside the NestJS service in `Africa/Cairo` time. There is no external scheduler.
- The nightly close runs in batches, and each `(profile, day)` is closed once. If the service restarts midway, it continues from where it stopped.
- If a second `api` instance is added later, jobs take an advisory lock in PostgreSQL so only one instance runs them.
- Locally: `docker compose` provides PostgreSQL, the service runs with `nest start --watch`, the Firebase Auth Emulator handles sign-in, and a seed script fills one stage program and two profiles.
- A health endpoint checks the database connection. An external uptime service calls it every minute.
- A heartbeat after the nightly close and after each backup. A missing heartbeat raises an alert.
- An alert when disk passes 70%, RAM 80%, or CPU 60% at peak. These are the same signals for growing the server.

## 16. Backup and restore

There are three layers, and the one that matters most is the copy outside the server and outside OVHcloud. The production target: lose no more than 5 minutes of data, and be back within one hour on a new server.

| Layer | Protects from | Retention | Cost |
| --- | --- | --- | --- |
| OVHcloud's daily server backup | A server fault or a mistake in its setup | The last 24 hours | Included in the VPS price |
| Encrypted daily `pg_dump` to Cloudflare R2 | Losing the server or the whole OVHcloud account, and deleting data by mistake | 7 daily, 4 weekly, 12 monthly | Free up to 10 GB |
| WAL archiving to R2, production only | Losing the day's work between two dumps | 14 days, with recovery to any moment in them | Within the same 10 GB |

- The first layer is not enough alone: one copy, a day old, at the same provider.
- Without WAL archiving the worst case is losing 24 hours of marks. With it, about 5 minutes.
- Tool for WAL: pgBackRest. Its maintainer announced the end of maintenance in April 2026 and returned in May with funding. The alternative is WAL-G.
- Backups are encrypted on the server before upload, with public keys only, and the bucket has a key limited to it. The main backup key never reaches the server.
- **Decided 22 November 2026:** every backup is also encrypted to a separate drill key whose private half is on the server, so the monthly drill below runs by itself. The cost: whoever takes over the server can read the backups as well as the live database. If that happens, a new drill key is made; older backups then open with the main key only.
- The app itself keeps unsent marks on the phone and sends them with an `op_id`, so a short outage loses nothing.

### Restore drills

1. Once a month: a job downloads the latest copy, opens it with the drill key in a temporary database on the production server itself, compares row counts, then removes it. A missing heartbeat raises the alert.
2. Real data is never moved to the staging server.
3. Once before launch: a full worst-case run. A new server from Terraform and Ansible, then a restore, with the real time recorded.

## 17. Scale, reliability and security

One server with 2 vCores and 4 GB is enough for 10,000 users with a wide margin. The expected peak is 10 to 20 requests a second. Growing after that means changing the server plan, not the design.

| Item | Number | Basis |
| --- | --- | --- |
| Registered users | 10,000 | The stated maximum |
| Active per day | 1,000 to 2,000 | The same ratio as 500 to 1,000 of every 5,000 |
| Sessions | 3 a day, 15 to 20 minutes each | Stated |
| API requests per session | About 30 | Assumption: most of a session is prayer and reading inside the app |
| Requests per day | About 180,000 | 2,000 x 3 x 30 |
| Average | About 2 requests a second | 180,000 over 86,400 seconds |
| Peak | 10 to 20 requests a second | A fifth of the day's requests in one hour gives 10; double as margin |
| Connected at the same moment at peak | About 350 | An estimate |
| `day_log` rows per year | About 0.7 million | 2,000 x 365 |
| `mark_event` rows per year | About 7 million | 10 marks a day per active user |
| Database size | Under 2 GB a year | Estimate at about 200 bytes a row with indexes |

- **Latency:** the server is in Europe. A normal request should take about 100 ms from Egypt; this is an estimate. The user feels less, because a mark appears at once from local storage and is sent in the background.
- **Capacity:** NestJS with PostgreSQL on 2 vCores should carry hundreds of requests a second for these endpoints. The real number comes from a k6 load test on staging before launch, with a 2,000-user peak scenario.

### Scaling ladder

| Step | When | Monthly cost |
| --- | --- | --- |
| 1. VPS-2: 4 vCores, 8 GB, 75 GB | CPU above 60% at peak, or RAM above 80% | From $8.50 |
| 2. VPS-3: 6 vCores, 12 GB, 100 GB | The same signals again | From $12.32 |
| 3. PostgreSQL on its own server | Database and API compete for CPU | A second server |
| 4. Two `api` instances behind a load balancer | Zero-downtime deploys are required, or one server has become a risk | A third server and a load balancer |
| 5. Read replica, and `day_log` partitioned by month | Follow-up reports have become heavy | By size |

At 10,000 users the expectation is to stay on VPS-1, or reach step 1 at most. Steps 1 and 2 are done from OVHcloud's control panel with no data move. `tenant_id` exists from day one, so a second church is configuration, not a redesign.

### Reliability

- One server is one point of failure. If it goes down, the service stops until it returns or a new server is built. The target is one hour.
- The app keeps marks on the device and sends them when the server returns, so the makhdoum finishes his day even when the server is down.
- Deploys and system updates stop the service for seconds and are done at quiet times.
- Events are written to `outbox` in the same transaction, so no medal or notification is lost if processing stops.
- An alert if the nightly close fails or the outbox queue falls behind.

### Security

- TLS in transit, and encrypted backups. The VPS disk itself is not encrypted.
- Row-level security on every table that has `profile_id` and `tenant_id`.
- The Core stores as little personal data as possible: name, birth date, gender, class, church and photo. Addresses stay in Church Admin; phones are stored as HMAC for matching only.
- Rate limiting on sign-in and on profile matching.
- The Integration API uses a separate server key that no app holds.

## 18. Data model

Every table that holds a person's data carries `tenant_id` (the church) and `profile_id`.

| Group | Table | Main fields |
| --- | --- | --- |
| Identity | `account` | Id and state |
| Identity | `account_identity` | Account, provider (Firebase project), the user's id there |
| Identity | `device` | Account, push token, platform (makhdoum app) |
| Identity | `profile` | Name, birth date, gender, `person_ref`, state |
| Identity | `account_profile` | Account, profile, role (self or guardian) |
| Identity | `system_admin`, `system_admin_invite` | The dashboard's users: email, password hash (scrypt), role (owner or admin), lockout; invites by the hash of their token. No church, no profile |
| Identity | `link_request` | A match waiting for servant review |
| Programs | `program` | The stage and its skin |
| Programs | `program_version` | Level ladder, items, tree thresholds, definition of a complete day |
| Programs | `enrollment` | Profile, program version, level, part, `level_since` |
| Notebook | `rule_version` | Profile, `effective_date`, the items of each weekday and their targets, who set it |
| Notebook | `day_log` | Profile, day, marks, `complete`, the rule version in force. Key `(profile_id, day)` |
| Notebook | `mark_event` | An immutable record of each mark, with `op_id` to prevent repeats |
| Notebook | `sacrament_event` | Profile, kind (confession or communion), date, source |
| Progress | `progress` | Current and longest streak, number of complete days, tree state |
| Progress | `medal_def` | Key, category, grade, condition |
| Progress | `medal_award` | Profile, medal, date awarded. Never deleted |
| Follow-up | `cohort`, `cohort_member` | The class or service and its members, with `external_ref` from Church Admin |
| Follow-up | `supervision` | Who follows, the scope (cohort or person), permissions |
| Follow-up | `daily_summary` | A calculated summary per profile and per cohort for the day |
| Follow-up | `access_log` | Who viewed whose data, and when |
| Notifications | `notification_pref`, `inbox_item` | Each profile's preferences and inbox |
| Features | `feature`, `feature_setting`, `feature_change_log` | Feature keys, their state per scope, and the change log |
| Integration | `sync_state`, `webhook_delivery` | Sync bookkeeping, and every outgoing event with its attempts |
| Insights | `request_count` | The API's requests per day, client app, route template and status class, with the total time. No IP, no user, no path; kept 400 days |
| System | `client_app` | Registered client apps and their scopes |
| System | `outbox` | Events handled by the worker inside the service |

- Marks in `day_log` are stored as JSON keyed by item, so adding an item to a stage needs no migration.
- `program_version` is never edited after publishing. Any change is a new version, so old days stay calculated by the rules of their time.
- `progress` and `daily_summary` are results calculated from `day_log` and can be recalculated at any time.

## 19. Decisions and trade-offs

Each decision has a known cost, and the alternative is named so that it can be challenged.

| Decision | Choice | Alternative | Cost and gain |
| --- | --- | --- | --- |
| Shape of the Core | Modular monolith | Microservices | Splitting later takes work, but running it now is much simpler |
| Database | PostgreSQL | Firestore, like E3traf | E3traf's logic must be re-attached to data, but follow-up reports and isolation are easier |
| The door to data | An API that holds the rules | Hasura directly on the database | Endpoints are written by hand, but rules are in one place and no client can skip them |
| Stages | One app with skins at run time | An app per stage | A bigger app and discipline in screen contracts, but the mother uses one app |
| Stage rules | Data in `program_version` | Code per stage | Schema design is harder at first, but a new stage needs no server release |
| Session | Token exchange and a Core session | Verifying the Firebase token on every request | One more endpoint, but the Core accepts several Firebase projects and any provider later |
| Church Admin's people | Synced to a copy in the Core | Asking Church Admin on every request | A short delay before a change arrives, but the Core does not fail when Church Admin is down |
| Events | Outbox on PostgreSQL | Kafka or Pub/Sub | A lower ceiling, but no extra service to run |
| The Core's database | Separate from Church Admin's | A new schema in Church Admin's PostgreSQL | A sync between the two, but a change in Church Admin never breaks the Core |
| Hosting | One VPS per environment at OVHcloud | Cloud Run with Neon | Backups, updates and monitoring are the team's job and one server is one point of failure, but the cost is fixed at about $5 a server, there is no cold start, and staging matches production |
| Push to Church Admin | Their own function sends, on request from the Core | The Core holds their Firebase key and sends | One more hop, but tokens and keys stay on their side and the app's existing notification handling is reused |
| The spiritual rule | Default from the stage program; the class servant and the priest may set a personal rule from Church Admin | Fully automatic, or set only by a confession father as in E3traf | One more permission and one more screen, but the rule can follow the person |
| Repositories | Three separate repositories | A monorepo | A cross-cutting change is two pull requests, but each part has its own people and access |
| Flutter API client | Generated from `openapi.json` into `core_domain` (26 November 2026; was written by hand) | Written by hand; or generated into its own repository | One generator to keep in step, but models and calls never drift from the contract and nothing is typed twice; no extra repository |
| Reminders | Push from the server only (26 November 2026; were local at prayer times) | Local notifications scheduled on the device | No reminder reaches a phone with no connection at that hour, but no Android alarm restrictions, no iOS limit of 64, and no reminder for an item already done |
| Secrets | One encrypted file per environment, written to `.env` and `api.env` by Ansible (26 November 2026; was GitHub Environments) | A secrets service such as Infisical | Rotation is by hand, but there is no extra service; the secrets are on the server either way |
| CI and deploy | Checks on the owner's machine before every push, enforced by a pre-push hook; GitHub Actions only by hand (1 December 2026, to save the quota); releases are scripts on the owner's machine; the staging server builds the image and passes it to production (26 November 2026; was GitHub Actions and GitHub Container Registry) | Hosted CI with a registry | Checks and releases wait for someone to run them, and staging spends a few minutes of CPU per build, but there are no CI minutes to pay for, no registry, and no Docker needed on the owner's machine |
| Branches | `staging` deploys to staging, `main` to production | `main` to staging and tags to production | Two long-lived branches to keep in step, but the path to production is a simple merge with approval |

## 20. Delivery plan and current status

### Phases

| Phase | Delivers | Done when |
| --- | --- | --- |
| 1. Foundation and notebook | The Core: identity, profiles, one stage's program, notebook, streak, tree, levels. The makhdoum app with one skin | A makhdoum marks his day and the tree grows, with results matching E3traf's behaviour in the same cases |
| 2. Several profiles and notifications | Profile switching, linking by matching, PIN, push and reminders, medals | One account with two profiles, each receiving its notification under its own name, and the isolation test passes |
| 3. Church Admin | The sync, follow-up relations, the two-way channel, class follow-up and makhdoum summary screens, the servant's notebook, setting the rule by the servant and the priest | A servant sees the progress of his class only, and the leader sees the servants' progress |
| 4. Remaining stages | The other skins and their programs, moving between stages | A makhdoum moves from one stage to the next with his history |
| 5. Extension | Trainings, outgoing events for other projects, the features dashboard | An external project integrates through the API with no change in the Core |

### Foundation checklist

1. **Accounts:** an OVHcloud account in the service's name with API keys; a Cloudflare account with DNS and R2 buckets; a domain; a Firebase project for staging; GitHub repositories with protection on `staging` and `main` (code only: no Actions, no Environments); the vault-encrypted secrets file of each environment.
2. **Server:** the `core-server` Terraform module with `envs/staging` applied and `envs/production` written; the Ansible playbook; Docker Compose with TLS working on the staging address; one drill of wiping staging and rebuilding it from scratch.
3. **Structure:** the three repositories; TypeScript strict, lint and formatter; a NestJS service with a health endpoint and an empty module to copy; a small two-stage Dockerfile; a lint rule for module boundaries.
4. **Database:** Prisma and the first migration (`tenant`, `account`, `profile`, `account_profile`); the app role and the first RLS policy; the per-request transaction that sets `app.profile_id`; the test that proves a profile cannot read another's data; a seed script.
5. **Shared basics:** the guard that verifies a Firebase token and exchanges it for a Core session; one error format, `request_id` and structured logging; the `outbox` table and its worker; jobs in Cairo time with a heartbeat; the OpenAPI contract generated in CI and Swagger UI on staging.
6. **Pipeline (local scripts):** `npm run ci` before each merge; `npm run release -- staging` building on the staging server and deploying after the checks pass; `npm run release -- production` with typed approval and the same image, tried against staging; one rollback drill.
7. **Backup and monitoring:** encrypted daily `pg_dump` from staging to R2; one restore into a temporary container; Sentry, uptime checks and heartbeats; disk, RAM and CPU alerts; a k6 load test on staging; WAL archiving prepared with the production server.
8. **For the team:** a README for running locally; "how to add a module" and "how to add a migration" pages; a pull-request template.

Foundation is done when a new developer clones, runs locally, adds an endpoint in a module, and sees it on staging after merging, without asking anyone.

### Current status, 21 November 2026

- **Design:** agreed. This document is the reference.
- **`khen-efi-infra`:** written (Terraform, Ansible, Docker Compose, backup job, README). It has passed static checks only and has not been applied to real accounts. It is not on GitHub yet.
- **Accounts:** OVHcloud, Cloudflare and the domain do not exist yet. The domain can wait: staging answers on plain HTTP at the server's IP until then.
- **`khen-efi-api`:** not started. It needs an empty repository, the staging server, and a Firebase project for the makhdoum app.

### Estimate for the backend

This is an estimate, not a commitment. It assumes one working session a day, access to E3traf's source code, a Firebase project for the makhdoum app, and reviews of the code as it lands. Flutter work is not included.

| Part | Estimate |
| --- | --- |
| Bringing staging up for real (first `apply` and fixes) | 1 to 2 sessions, once the accounts exist |
| Pipeline: `npm run release` builds and deploys | 1 session |
| Notebook backend: sign-in, profiles, notebook, progress | 9 to 10 sessions |
| Rest of the backend: follow-up, sync, matching, notifications, features | 2 to 3 more weeks |

About 3 weeks until the notebook works on staging with one-command releases, and 5 to 6 weeks for the whole backend. The suggested order is one full path first (sign in, profile, mark today, streak moves), so that the Flutter developer can start against a real API early.

## 21. Open items and things to verify

| Item | State |
| --- | --- |
| The Core's database is separate from Church Admin's | Assumed, not explicitly confirmed |
| One church now, with `tenant_id` ready in every table | Assumed, not explicitly confirmed |
| The name `coreEvents` and the shape of its envelope | A proposal. Needs agreement from whoever owns Church Admin's functions |
| A person's `id` in Church Admin is stable and never changes | To be checked in Church Admin's code before building the sync |
| Phone and birth date are recorded for most people in Church Admin | Will show when matching is tested on staging |
| The service leader views servants' notebooks but does not set rules | Assumption, changed on request |
| A makhdoum cannot edit his own rule | Assumption |
| Every Church Admin user is linked to a person record | Assumption. If one is not, the admin links him once before he opens his notebook |
| Prisma details for row-level security and the per-request transaction | From experience, not checked against current documentation. The isolation test is the proof |
| Server capacity | An estimate until the k6 load test on staging |
| OVHcloud VPS price by commitment length | To be read on the order page |
| Firebase Auth free tier for Google and Apple sign-in | To be confirmed on the pricing page |
| Apple sign-in required next to Google on iOS | Believed to be an App Store rule; to be confirmed before submission |
| First release | The image and the server's deploy (migrations, switch, health, rollback) ran on real Docker on 26 November 2026; SSH to a real server and the staging machine itself are proven by the first release |
| First Terraform run | Never run. VPS-1 is often out of stock, and the OVHcloud provider has a known issue where the first `apply` can report an error after the order went through |

## 22. Sources

- OVHcloud VPS plans: https://www.ovhcloud.com/en/vps/best-vps/
- OVHcloud Terraform provider: https://www.ovhcloud.com/en/public-cloud/terraform/
- Provision an OVH VPS and domain with Terraform (leward): https://leward.eu/provision-an-ovh-vps-domain-with-terraform/
- OVHcloud, Getting started with a VPS: https://docs.ovhcloud.com/en/guides/bare-metal-cloud/virtual-private-servers/starting-with-a-vps
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- About FCM messages (Firebase): https://firebase.google.com/docs/cloud-messaging/concept-options
- PostgreSQL backup strategy (Netdata): https://www.netdata.cloud/guides/postgres/postgres-backup-strategy/
- pgBackRest maintenance status (OptimaData): https://www.optimadata.nl/en/nieuws/pgbackrest-discontinues-developmentop/
- Church Admin repository: https://github.com/Andrew-Bekhiet/church_admin (files read: `register_fcm_token.ts`, `notify_screen_capture_attempt.ts`, `hasura_interface.ts`, `notification.dart`, `notifications_service_callbacks.dart`)
- Feature documents supplied for Church Admin and E3traf
