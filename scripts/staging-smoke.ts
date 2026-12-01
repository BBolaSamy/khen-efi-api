// Calls a live server the way the apps do, end to end, and cleans up after itself (S-091).
//   npm run staging:smoke -- <base url> <makhdoum service account key.json> [integration key]
// The makhdoum user is a temporary Firebase user made with the project's own key; the Core
// account it signs in to is deleted at the end (DELETE /v1/account), and so is the Firebase user.
// Church Admin's sign-in is not covered: the Core holds no key of Church Admin's project.
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
   the answers of a live server are untyped JSON, checked here field by field. */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const [baseArg, keyPath, integrationKey] = process.argv.slice(2);
if (!baseArg || !keyPath) {
  console.error(
    'usage: npm run staging:smoke -- <base url> <service account key.json> [integration key]',
  );
  process.exit(2);
}
const BASE = baseArg.replace(/\/$/, '');
const SMOKE_UID = `smoke-${Date.now()}`;

interface Result {
  step: string;
  ok: boolean;
  detail: string;
}
const results: Result[] = [];

interface Reply {
  status: number;
  // Response bodies are untyped JSON, as in the end-to-end client.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

async function call(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

async function step(name: string, fn: () => Promise<string>): Promise<boolean> {
  try {
    const detail = await fn();
    results.push({ step: name, ok: true, detail });
    console.log(`ok    ${name}: ${detail}`);
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ step: name, ok: false, detail });
    console.log(`FAIL  ${name}: ${detail}`);
    return false;
  }
}

function expect(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

async function main(): Promise<void> {
  const json = JSON.parse(readFileSync(keyPath!, 'utf8')) as { project_id: string };
  const credential = cert(json as Parameters<typeof cert>[0]);
  const app = initializeApp({ credential, projectId: json.project_id }, `smoke-${Date.now()}`);
  const auth = getAuth(app);
  let access = '';
  let refresh = '';
  let profileId = '';
  let programId = '';
  const today = cairoToday();

  try {
    await step('health', async () => {
      const r = await call('GET', '/health');
      expect(r.status === 200, `status ${r.status}`);
      expect(r.body?.database === 'up', `database ${JSON.stringify(r.body?.database)}`);
      return `version ${r.body?.version}, database up`;
    });

    const signedIn = await step(
      'sign-in: a real makhdoum-staging ID token for a Core session',
      async () => {
        const customToken = await auth.createCustomToken(SMOKE_UID);
        const { access_token: google } = await credential.getAccessToken();
        const res = await fetch(
          'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken',
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${google}`,
              'x-goog-user-project': json.project_id,
            },
            body: JSON.stringify({ token: customToken, returnSecureToken: true }),
          },
        );
        const idToken = ((await res.json()) as { idToken?: string }).idToken;
        expect(!!idToken, 'Google gave no ID token');
        const r = await call('POST', '/v1/auth/exchange', {
          body: { id_token: idToken, client_app: 'makhdoum-app' },
        });
        expect(r.status === 200, `exchange ${r.status} ${JSON.stringify(r.body)}`);
        access = r.body.access_token;
        refresh = r.body.refresh_token;
        return `session for account ${String(r.body.account_id).slice(0, 8)}…`;
      },
    );
    if (!signedIn) return;

    await step('refresh rotates the tokens', async () => {
      const r = await call('POST', '/v1/auth/refresh', { body: { refresh_token: refresh } });
      expect(r.status === 200, `status ${r.status}`);
      access = r.body.access_token;
      refresh = r.body.refresh_token;
      return 'new pair';
    });

    await step('a test profile (development route, not in production)', async () => {
      const r = await call('POST', '/v1/dev/profiles', {
        token: access,
        body: {
          op_id: randomUUID(),
          display_name: 'مينا اختبار',
          stage: 'secondary',
          role: 'self',
          birth_date: '2010-05-05',
          gender: 'male',
        },
      });
      expect(r.status === 201, `status ${r.status} ${JSON.stringify(r.body)}`);
      profileId = r.body.id;
      programId = r.body.program_id;
      return `profile ${profileId.slice(0, 8)}…, stage ${r.body.stage}, features ${r.body.features}`;
    });

    await step('the program of the stage', async () => {
      const r = await call('GET', `/v1/programs/${programId}`, { token: access });
      expect(r.status === 200, `status ${r.status}`);
      return `${r.body.items.length} items, ${r.body.levels.count} levels`;
    });

    await step("today's day, then a mark (op_id replayed once)", async () => {
      const day = await call('GET', `/v1/profiles/${profileId}/days/${today}`, { token: access });
      expect(day.status === 200, `read ${day.status}`);
      const body = { op_id: randomUUID(), item: 'prayer_prime', value: 1 };
      const path = `/v1/profiles/${profileId}/days/${today}/marks`;
      const first = await call('POST', path, { token: access, body });
      const again = await call('POST', path, { token: access, body });
      expect(first.status === 200 && again.status === 200, `marks ${first.status}/${again.status}`);
      expect(
        JSON.stringify(first.body) === JSON.stringify(again.body),
        'the replay answered differently',
      );
      return `${day.body.items.length} items today, streak ${first.body.progress.streak}`;
    });

    const reads: [string, string][] = [
      ['progress', `/v1/profiles/${profileId}/progress`],
      ['medals', `/v1/profiles/${profileId}/medals`],
      ['rule (with upcoming)', `/v1/profiles/${profileId}/rule`],
      ['days range (week strip)', `/v1/profiles/${profileId}/days?from=${today}&to=${today}`],
      ['account screen', `/v1/profiles/${profileId}/about`],
      ['inbox (unread counter)', `/v1/profiles/${profileId}/inbox`],
      ['notification preferences', `/v1/profiles/${profileId}/notification-prefs`],
      ['item reminders', `/v1/profiles/${profileId}/item-reminders`],
      ['library shelf', `/v1/profiles/${profileId}/library`],
      ['points board', `/v1/profiles/${profileId}/leaderboard?period=year`],
      ['facts', `/v1/profiles/${profileId}/facts`],
      ['edit requests', `/v1/profiles/${profileId}/edit-requests`],
      ['join requests', '/v1/profiles/join-requests'],
    ];
    for (const [name, path] of reads) {
      await step(name, async () => {
        const r = await call('GET', path, { token: access });
        expect(r.status === 200, `status ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
        const unread = r.body && 'unread_count' in r.body ? `, unread ${r.body.unread_count}` : '';
        return `200${unread}`;
      });
    }

    await step('a device for push, then sign-out with it', async () => {
      const device = await call('POST', '/v1/devices', {
        token: access,
        body: {
          op_id: randomUUID(),
          push_token: `smoke-${randomUUID()}-push-token`,
          platform: 'android',
        },
      });
      expect(device.status === 200, `device ${device.status}`);
      const out = await call('POST', '/v1/auth/sign-out', {
        token: access,
        body: { op_id: randomUUID(), device_id: device.body.id },
      });
      expect(out.status === 204, `sign-out ${out.status}`);
      const dead = await call('POST', '/v1/auth/refresh', { body: { refresh_token: refresh } });
      expect(dead.status === 401, `refresh after sign-out ${dead.status}`);
      return 'the session ended on the server';
    });

    await step('delete the account (the test profile goes with it)', async () => {
      const r = await call('DELETE', '/v1/account', {
        token: access,
        body: { op_id: randomUUID(), confirm: 'DELETE' },
      });
      expect(r.status === 200, `status ${r.status} ${JSON.stringify(r.body)}`);
      return JSON.stringify(r.body);
    });

    if (integrationKey) {
      await step("Church Admin's backend: the integration key", async () => {
        const r = await call('GET', '/v1/integration/counts', {
          headers: { 'X-Integration-Key': integrationKey },
        });
        expect(r.status === 200, `status ${r.status}`);
        return `counts ${JSON.stringify(r.body)}`;
      });
      // Invented records, then their deletion (archived, as Church Admin's own deletions are).
      const key = { 'X-Integration-Key': integrationKey };
      const ref = `smoke-${Date.now()}`;
      const created = new Date().toISOString();
      const later = new Date(Date.now() + 1000).toISOString();
      await step(
        'integration: a class, a person, a membership, then all three removed',
        async () => {
          const put = (path: string, body: unknown) =>
            call('PUT', `/v1/integration/${path}`, { headers: key, body });
          const cohort = await put(`cohorts/${ref}-class`, {
            name: 'فصل اختبار',
            kind: 'class',
            study_year: 10,
            updated_at: created,
          });
          expect(
            cohort.status === 200 && cohort.body.state === 'active',
            `cohort ${cohort.status}`,
          );
          const person = {
            name: 'بيشوي اختبار',
            gender: 'male',
            birth_date: '2010-04-04',
            study_year: 10,
            updated_at: created,
          };
          const p1 = await put(`people/${ref}-p`, person);
          expect(p1.status === 200 && p1.body.applied === true, `person ${p1.status}`);
          const again = await put(`people/${ref}-p`, person);
          expect(
            again.status === 200 && again.body.applied === false,
            `same record ${again.status}`,
          );
          const member = {
            kind: 'membership',
            person_ref: `${ref}-p`,
            cohort_ref: `${ref}-class`,
            updated_at: created,
          };
          const m1 = await put(`assignments/${ref}-m`, member);
          expect(m1.status === 200 && m1.body.state === 'active', `membership ${m1.status}`);
          const m2 = await put(`assignments/${ref}-m`, {
            ...member,
            deleted: true,
            updated_at: later,
          });
          expect(m2.body.state === 'removed', `membership removed ${JSON.stringify(m2.body)}`);
          const p2 = await put(`people/${ref}-p`, { ...person, deleted: true, updated_at: later });
          expect(p2.body.state === 'archived', `person archived ${JSON.stringify(p2.body)}`);
          const c2 = await put(`cohorts/${ref}-class`, {
            name: 'فصل اختبار',
            kind: 'class',
            deleted: true,
            updated_at: later,
          });
          expect(c2.body.state === 'archived', `cohort archived ${JSON.stringify(c2.body)}`);
          return 'written, replayed, removed';
        },
      );
      await step('the integration API refuses a wrong key', async () => {
        const r = await call('GET', '/v1/integration/counts', {
          headers: { 'X-Integration-Key': 'wrong' },
        });
        expect(r.status === 401, `status ${r.status}`);
        return '401';
      });
    }
  } finally {
    await auth.deleteUser(SMOKE_UID).catch(() => undefined);
    await deleteApp(app);
  }
}

main()
  .then(() => {
    const failed = results.filter((r) => !r.ok);
    console.log(`\nstaging:smoke: ${results.length - failed.length}/${results.length} passed`);
    process.exit(failed.length === 0 ? 0 : 1);
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
