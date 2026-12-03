/**
 * Checks the backend against a real Firebase project with the backend's own classes, so a
 * pass means the service itself can sign people in and send pushes. Nothing secret is
 * printed. Run it on your machine with the project's service account key:
 *
 *   npm run firebase:check -- path/to/firebase-adminsdk.json
 *   FCM_SERVICE_ACCOUNT_JSON='{...}' npm run firebase:check     (as the server holds it)
 *
 * 1. Google accepts the key (an access token is issued).
 * 2. FCM accepts a message (dry run to a topic: validated, delivered to nobody).
 * 2b. FCM accepts one message of every notification kind, built as the backend builds it
 *    (data keys, APNs sound, Android channel), in a dry run. Run it before FCM goes on.
 * 3. The backend's push sender (FcmTransport) reaches FCM, and a dead device token is
 *    reported back as dead, which is what the backend removes.
 * 4. Sign-in: a temporary user gets a real ID token from Google, and the backend's verifier
 *    (FirebaseVerifier) accepts it for this project. The temporary user is deleted.
 */
import { readFileSync } from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { FirebaseVerifier } from '../src/modules/identity/infra/firebase-verifier';
import { Kind, KIND_NAMES } from '../src/modules/notifications/domain/kinds';
import { pushFor } from '../src/modules/notifications/domain/push';
import { FcmTransport, fcmPayload } from '../src/modules/notifications/infra/push-transport';

// A real check: the Auth Emulator must not stand in for Firebase.
delete process.env.FIREBASE_AUTH_EMULATOR_HOST;

const CHECK_UID = 'core-integration-check';

/** Each kind's own data keys, as the backend sends them (docs/api/makhdoum-app.md 8.2). */
const SAMPLE_DATA: Record<Kind, Record<string, string>> = {
  item_reminder: { items: 'prayer_prime,bible', day: '2026-12-03' },
  tree_reminder: { day: '2026-12-03' },
  communion_reminder: { day: '2026-12-06' },
  confession_reminder: { day: '2026-12-06' },
  fast_reminder: { day: '2026-12-03', fast: 'Christmas' },
  level_up: { level: '2', part: '1' },
  level_changed: {},
  medal: { medal_keys: 'streak_7,complete_10' },
  rule_changed: { effective_date: '2026-12-04' },
  encouragement: { servant_name: 'check' },
  link: {},
  library: { book_id: 'check' },
  edit_request: { request_id: 'check', state: 'approved' },
};

function serviceAccountJson(): string {
  const path = process.argv[2];
  if (path) return readFileSync(path, 'utf8');
  if (process.env.FCM_SERVICE_ACCOUNT_JSON) return process.env.FCM_SERVICE_ACCOUNT_JSON;
  throw new Error('give the key file as an argument, or set FCM_SERVICE_ACCOUNT_JSON');
}

const results: { step: string; ok: boolean; detail: string }[] = [];
async function step(name: string, run: () => Promise<string>): Promise<boolean> {
  try {
    results.push({ step: name, ok: true, detail: await run() });
    return true;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    results.push({
      step: name,
      ok: false,
      detail: `${err.code ?? ''} ${err.message ?? String(e)}`.trim(),
    });
    return false;
  }
}

async function main(): Promise<void> {
  const json = serviceAccountJson();
  const account = JSON.parse(json) as { project_id: string; client_email: string };
  const projectId = account.project_id;
  const credential = cert(JSON.parse(json) as object);
  const app = initializeApp({ credential, projectId }, 'firebase-check');
  console.log(`Firebase project: ${projectId} (${account.client_email})\n`);

  const keyOk = await step('1. Google accepts the key', async () => {
    const token = await credential.getAccessToken();
    return `access token issued, valid ${Math.round(token.expires_in / 60)} min`;
  });
  if (!keyOk) return;

  await step('2. FCM accepts a message (dry run, delivered to nobody)', async () => {
    const id = await getMessaging(app).send(
      { topic: 'core-integration-check', notification: { title: 'check', body: 'check' } },
      true,
    );
    return id;
  });

  await step('2b. FCM accepts every push kind as the backend builds it (dry run)', async () => {
    for (const kind of KIND_NAMES) {
      const message = pushFor('check', kind, 'check', 'check', {
        ...SAMPLE_DATA[kind],
        inbox_item_id: 'check',
      });
      await getMessaging(app)
        .send({ topic: 'core-integration-check', ...fcmPayload(message) }, true)
        .catch((e: { code?: string; message?: string }) => {
          throw Object.assign(new Error(`${kind}: ${e.message ?? 'refused'}`), { code: e.code });
        });
    }
    return `${KIND_NAMES.length} kinds accepted: ${KIND_NAMES.join(', ')}`;
  });

  await step("3. The backend's push sender reaches FCM", async () => {
    const dead = 'not-a-real-device-token';
    const { deadTokens } = await new FcmTransport(json).send([dead], {
      title: 'check',
      body: 'check',
      data: { kind: 'check', profile_id: 'check' },
    });
    if (!deadTokens.includes(dead)) throw new Error('FCM did not report the fake token as dead');
    return 'FCM answered; the fake device token came back as dead (the backend would remove it)';
  });

  await step('4. Sign-in: a real Google ID token passes the backend verifier', async () => {
    const auth = getAuth(app);
    try {
      const customToken = await auth.createCustomToken(CHECK_UID);
      const { access_token: accessToken } = await credential.getAccessToken();
      const res = await fetch(
        'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${accessToken}`,
            'x-goog-user-project': projectId,
          },
          body: JSON.stringify({ token: customToken, returnSecureToken: true }),
        },
      );
      const body = (await res.json()) as { idToken?: string; error?: { message: string } };
      if (!body.idToken)
        throw new Error(`Google gave no ID token: ${body.error?.message ?? res.status}`);
      const { uid } = await new FirebaseVerifier().verify(body.idToken, projectId);
      if (uid !== CHECK_UID) throw new Error(`verified the wrong user: ${uid}`);
      return `ID token verified for project ${projectId}`;
    } finally {
      await auth.deleteUser(CHECK_UID).catch(() => undefined);
    }
  });
}

main()
  .catch((e: unknown) => results.push({ step: 'setup', ok: false, detail: String(e) }))
  .finally(() => {
    for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.step}\n      ${r.detail}`);
    const failed = results.some((r) => !r.ok);
    console.log(failed ? '\nFirebase check failed.' : '\nFirebase check passed.');
    process.exit(failed ? 1 : 0);
  });
