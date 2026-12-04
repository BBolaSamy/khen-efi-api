# Release (S-009)

Deploy runs on your own machine (design section 15). There is no image registry, and GitHub
Actions only checks, and only when started by hand: every push is checked on your machine
first (`npm run pre-pr`, enforced by the pre-push hook). It holds no secret and deploys nothing. Two commands:

| Command | What it does |
| --- | --- |
| `npm run ci` | Every check, before each merge into `staging` |
| `npm run release -- <staging\|production>` | Ships a commit to a server |

The server's half is `khen-efi-infra`'s `compose/release/release.sh`, installed at
`/opt/core/release/release.sh` by the playbook.

## Once, before the first release

1. The server is set up by `khen-efi-infra`'s README (Terraform, then Ansible). The secrets file
   (`secrets.staging.yml`) holds the API's secrets too: `auth_token_secret` and
   `phone_hmac_key` at least. Ansible writes them to `/opt/core/api.env`; a release never
   carries secrets.
2. In this repository's `.env` (ignored by git):

   ```
   RELEASE_STAGING_SSH=deploy@<staging ip or host>
   RELEASE_PRODUCTION_SSH=deploy@<production ip or host>
   ```

   `ssh deploy@<host>` must work without a password prompt (your key in `deploy_public_keys`,
   or a restricted key in `release_public_keys`).
3. Check the Firebase project with its service account key before it goes on the server:
   `npm run firebase:check -- path/to/key.json`. It uses the backend's own sign-in verifier
   and push sender against the real project (a temporary user is made and deleted; a push
   is a dry run). Step 2b sends one message of every notification kind, built as the backend
   builds it, as a dry run: run it before `fcm_service_account_json` is set, so a message FCM
   refuses is found before any device is. Keep the key out of the repository (`.gitignore` refuses
   `*firebase-adminsdk*.json`); on the server it is `fcm_service_account_json` in
   `secrets.staging.yml`.
4. After the first release, register the real Firebase project ids in `client_app` (see the
   README, "Client apps"). Staging's makhdoum project is `makhdoum-staging`; Church Admin and
   the dashboard (`core-admin`) use `church-data-admin`. Done on staging on 1 December 2026.
   The dashboard no longer signs in with Firebase (S-106): its first owner runs, once,
   `ssh deploy@<ip> 'docker exec -e ADMIN_URL=https://admin.<host> core-api-1 node dist/main.js
   system-admin invite --owner <his email>'`, opens the link it prints (24 hours, works once)
   and chooses his password. The same command gives a new link to an owner who lost his.
5. Then test the live server end to end: `npm run staging:smoke -- <base url> <makhdoum key.json>
   <integration key>` (a real sign-in, the notebook, sign-out, account deletion, and the
   integration API with invented records; it cleans up after itself).
   For the whole contract, run `INTEGRATION_KEY=<key> npm run staging:full -- <base url>
   <makhdoum key.json> [church-admin key.json]` (add `ADMIN_EMAIL` and `ADMIN_PASSWORD` of a
   dashboard admin for its part, S-106). It calls every endpoint of `openapi.json` as
   the apps do, prints which ones it reached, and removes what it made. The key comes from the
   environment so it stays out of logs; read it with
   `ssh deploy@<ip> 'grep ^INTEGRATION_API_KEY= /opt/core/api.env' | cut -d= -f2-`.
   - Without a key of Church Admin's Firebase project, the servant and dashboard routes are
     only checked to refuse a makhdoum session.
   - What the API cannot remove (archived people and cohorts, disabled users, logs) is listed in
     `out/full-run-<time>.json`.
   - Joining is limited to 20 attempts a day per IP, and one run makes 5 (8 with Church
     Admin), so run it at most a few times a day. First on staging on 1 December 2026: 35/35
     steps, 50 endpoints fully and 33 refusals only.
   - Without Church Admin's key, its screens can still be tested live: point `church-admin` and
     `core-admin` in `client_app` at the makhdoum project for the run only, pass the makhdoum
     key twice, and point them back at the end (in a shell `trap`, so a failure puts them back
     too). On 1 December 2026, with the owner's approval: 48/48 steps, all 83 endpoints live.
   - The dashboard's switches are put back by value, as explicit rows (the API cannot remove
     one). Delete the `feature_setting` and `church_setting` rows the run wrote, and the
     `core:` profiles of people who wrote their own, when you clean the test data.
   - The dashboard itself (khen-efi-admin, on `https://admin.139-99-105-53.sslip.io`) was
     tested live the same way on 1 December 2026, on 4d82943, with the owner's approval: an
     admin synced with `admin: true`, his real makhdoum ID token exchanged as `core-admin`
     while the two rows pointed at the makhdoum project (a `trap` put them back), then the
     numbers, the users list, a switch on and off, the setting, the row counts, the ping and
     the traffic: 24/24. Its screens read the same live session from a development server on
     `localhost`. The makhdoum project has no web app and no email sign-in, so a browser
     sign-in there is not possible; the Firebase step of the dashboard was proven against the
     Auth Emulator. Everything it made was removed (one transaction keyed on its `dashlive-`
     refs, its two accounts and the minutes of the run; access_log needs
     `app.erasing_profile = on`); `request_count` keeps the run's traffic, by design.

Your machine needs Node, Java 21 (the Auth Emulator) and `git`. It does not need Docker: the
staging server builds the image.

## Before each merge: `npm run ci`

Runs `check:all` (lint, typecheck, unit, boundaries, OpenAPI, routes, breaking changes, schema,
integration, end to end). Starts the local database and the Auth Emulator if they are not
running and stops them after. Merge into `staging` only when it passes.

## Staging: `npm run release -- staging`

1. Takes the tip of your local `staging` branch. If staging already runs it, stops.
2. Checks it out clean in a temporary folder, runs `npm ci` and every check there, with the
   contract compared against the commit staging runs now (`OPENAPI_BASE_REF`). Your
   uncommitted work never reaches a server.
3. Sends the commit's source (`git archive`) over SSH; the server builds `core-api:<sha>`.
4. The server deploys it:
   - migrations as a one-off container (`core_owner`);
   - `api` is recreated on the new image;
   - `/health` must answer with the new version and `database: up` within a minute.

   If the migrations or the health check fail, the previous image runs again and the command
   fails.

## Production: `npm run release -- production`

1. Merge `staging` into `main` first.
2. The script looks for the staging release whose code is exactly `main`'s (same tree), and
   refuses if there is none: production only gets what staging ran.
3. It shows the commit and what production runs now, and waits for you to type `production`.
4. It copies that same image from staging to production through your machine. No rebuild.
5. Same deploy as staging.

## Rollback

```bash
npm run release -- history staging          # every release, oldest first
npm run release -- rollback staging <sha>
npm run release -- rollback production <sha>   # asks for "production" again
```

Each server keeps the last five images. Migrations are written to stay compatible with the
previous release (add before remove), so a rollback needs no database change. Practise one
rollback on staging before launch (design section 20).

## When it fails

| Message | Meaning |
| --- | --- |
| `RELEASE_STAGING_SSH is not set` | Add it to `.env` |
| `main's code was never released on staging` | Release staging, then merge into `main` again |
| `migrations failed; nothing was switched` | Read the output above it; the old version still runs |
| `did not answer /health` | The new version started badly; the old one runs again. `ssh <host> 'cd /opt/core && docker compose logs api --tail 200'` |
| `API_IMAGE=...: clear api_image in group_vars` | Someone pinned an image in Ansible; clear it and run the playbook with `--tags app` |
