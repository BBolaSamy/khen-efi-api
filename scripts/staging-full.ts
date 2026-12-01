// Calls every endpoint of a live server the way the two apps and Church Admin's backend do,
// with real assertions, and cleans up after itself (S-092). staging-smoke.ts is the short check;
// this is the whole contract.
//
//   INTEGRATION_KEY=<key> npm run staging:full -- <base url> <makhdoum key.json> [church-admin key.json]
//
// - The integration key comes from the environment, never from argv, so it stays out of process
//   lists and logs. On a server: ssh deploy@<ip> 'grep ^INTEGRATION_API_KEY= /opt/core/api.env'.
// - The Church Admin part runs only with a key of the Firebase project that the church-admin
//   client app points to. Without it, each of its routes is still called once from a makhdoum
//   session and must refuse it (403).
// - The dashboard has its own users (S-106): ADMIN_EMAIL and ADMIN_PASSWORD of a system admin,
//   from the environment. Without them it only checks that a Firebase token is refused.
// - A key argument "emulator:<project id>" uses the Firebase Auth Emulator
//   (FIREBASE_AUTH_EMULATOR_HOST), to try this script on a local service first.
// - Every ref and cohort name carries one run prefix (full-<time>); people keep invented Arabic
//   names, because joining matches on them. What the API cannot remove (archived integration
//   rows, disabled users, logs) is listed in <FULL_RUN_OUT or out/>/full-run-<time>.json.
// - Nothing here runs against production: the development route it needs does not exist there.
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment,
   @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call --
   the answers of a live server are untyped JSON, checked here field by field. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const [baseArg, makhdoumKeyArg, churchAdminKeyArg] = process.argv.slice(2);
if (!baseArg || !makhdoumKeyArg) {
  console.error(
    'usage: INTEGRATION_KEY=<key> npm run staging:full -- <base url> <makhdoum key.json> ' +
      '[church-admin key.json]',
  );
  process.exit(2);
}
const BASE = baseArg.replace(/\/$/, '');
const STAMP = Date.now();
const RUN = `full-${STAMP}`;
const INTEGRATION_KEY = process.env.INTEGRATION_KEY ?? '';
// The dashboard has its own users (S-106): a system admin's email and password, from the
// environment like the key. Without them its part only checks that Firebase is refused.
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
const OUT_DIR = process.env.FULL_RUN_OUT ?? 'out';

// ---------------------------------------------------------------------------------------------
// Operations of the contract, and which of them this run reached.

interface Operation {
  key: string;
  tag: string;
  pattern: RegExp;
  params: number;
}

const OPERATIONS: Operation[] = (() => {
  const spec = JSON.parse(readFileSync(join(__dirname, '..', 'openapi.json'), 'utf8')) as {
    paths: Record<string, Record<string, { tags?: string[] }>>;
  };
  const ops: Operation[] = [];
  for (const [template, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      ops.push({
        key: `${method.toUpperCase()} ${template}`,
        tag: op.tags?.[0] ?? '',
        pattern: new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`),
        params: (template.match(/\{/g) ?? []).length,
      });
    }
  }
  // A fixed segment wins over a parameter (/v1/profiles/claim, not /v1/profiles/{id}).
  return ops.sort((a, b) => a.params - b.params);
})();

type Mark = 'ok' | 'refusal' | 'fail';
const coverage = new Map<string, { mark: Mark; step: string }>();
const unmatched = new Set<string>();
let stepOps: string[] = [];

interface Result {
  step: string;
  ok: boolean;
  detail: string;
}
const results: Result[] = [];

/** A step: its calls count for coverage as a full flow, or (refusal) as a refusal only. */
async function step(
  name: string,
  fn: () => Promise<string>,
  kind: 'flow' | 'refusal' = 'flow',
): Promise<boolean> {
  stepOps = [];
  let ok = true;
  let detail: string;
  try {
    detail = await fn();
  } catch (error) {
    ok = false;
    detail = error instanceof Error ? error.message : String(error);
  }
  for (const key of stepOps) {
    const before = coverage.get(key);
    if (!ok) coverage.set(key, { mark: 'fail', step: name });
    else if (before?.mark === 'fail') continue;
    else if (kind === 'flow') coverage.set(key, { mark: 'ok', step: name });
    else if (!before) coverage.set(key, { mark: 'refusal', step: name });
  }
  results.push({ step: name, ok, detail });
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}: ${detail}`);
  return ok;
}

function expect(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

/** Fails the step at once when an earlier step did not give what this one needs. */
function need<T>(value: T | undefined | null | '', what: string): T {
  if (value === undefined || value === null || value === '') {
    throw new Error(`skipped: ${what} is missing (an earlier step failed)`);
  }
  return value;
}

// ---------------------------------------------------------------------------------------------
// HTTP, as the apps call it.

interface Reply {
  status: number;
  // Response bodies are untyped JSON, as in the end-to-end client.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
}

interface CallOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
  raw?: { contentType: string; bytes: Uint8Array };
}

async function call(method: string, path: string, opts: CallOptions = {}): Promise<Reply> {
  const bare = path.split('?')[0]!;
  const op = OPERATIONS.find((o) => o.key.startsWith(`${method} `) && o.pattern.test(bare));
  if (op) stepOps.push(op.key);
  else unmatched.add(`${method} ${bare}`);

  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  let body: string | Buffer | undefined;
  if (opts.raw) {
    headers['Content-Type'] = opts.raw.contentType;
    body = Buffer.from(opts.raw.bytes);
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${path}`, { method, headers, body });
  const type = res.headers.get('content-type') ?? '';
  let parsed: unknown = null;
  if (type.startsWith('image/')) {
    parsed = { bytes: (await res.arrayBuffer()).byteLength, type };
  } else {
    const text = await res.text();
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

const integrationHeaders = (key = INTEGRATION_KEY) => ({ 'X-Integration-Key': key });
const sync = (path: string, body: unknown) =>
  call('PUT', `/v1/integration/${path}`, { headers: integrationHeaders(), body });

/** A body for a failure message, with every token cut to its first characters. */
const TOKEN_KEYS = /^(access_token|refresh_token|id_token|idToken|token)$/;
const redacted = (body: unknown) =>
  JSON.stringify(body, (key, value: unknown) =>
    TOKEN_KEYS.test(key) && typeof value === 'string' ? `${value.slice(0, 8)}…` : value,
  );

/** The status and the start of the body, for a failure message. */
const said = (r: Reply) =>
  `${r.status} ${typeof r.body === 'object' ? redacted(r.body).slice(0, 300) : String(r.body)}`;

function expectStatus(r: Reply, status: number, what: string): void {
  expect(r.status === status, `${what}: expected ${status}, got ${said(r)}`);
}

function expectError(r: Reply, status: number, code: string, what: string): void {
  expect(
    r.status === status && r.body?.error?.code === code,
    `${what}: expected ${status} ${code}, got ${said(r)}`,
  );
}

const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

// ---------------------------------------------------------------------------------------------
// What this run made, for the cleanup and for the leftovers file.

const made = {
  run: RUN,
  base: BASE,
  started_at: new Date(STAMP).toISOString(),
  firebase_users: [] as string[],
  accounts: [] as { who: string; client_app: string; account_id: string; deleted: boolean }[],
  profiles: [] as { who: string; id: string; how: string }[],
  integration: {
    cohorts: [] as string[],
    people: [] as string[],
    assignments: [] as string[],
    users: [] as string[],
  },
  library_books: [] as string[],
  left_on_server: [] as string[],
};

function markDeleted(account: string): void {
  const row = made.accounts.find((x) => x.account_id === account);
  if (row) row.deleted = true;
}

// ---------------------------------------------------------------------------------------------
// Firebase: a real project (its service account key) or the Auth Emulator.

interface Firebase {
  project: string;
  /** A fresh ID token for this uid; the user is made on first use. */
  idToken(uid: string): Promise<string>;
  /** Deletes every user this run made, and frees the SDK. */
  close(): Promise<void>;
}

/** The token format of the Auth Emulator: unsigned, accepted only by a service using it. */
function unsignedIdToken(projectId: string, uid: string): string {
  const iat = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    auth_time: iat,
    user_id: uid,
    sub: uid,
    iat,
    exp: iat + 3600,
    firebase: { identities: {}, sign_in_provider: 'custom' },
  })}.`;
}

function firebase(arg: string, label: string): Firebase {
  const uids = new Set<string>();
  if (arg.startsWith('emulator:')) {
    const project = arg.slice('emulator:'.length);
    const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    if (!host) throw new Error('emulator: set FIREBASE_AUTH_EMULATOR_HOST');
    const base = `http://${host}/identitytoolkit.googleapis.com/v1/projects/${project}`;
    const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
    return {
      project,
      async idToken(uid) {
        const res = await fetch(`${base}/accounts`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ localId: uid }),
        });
        if (!res.ok && res.status !== 400) throw new Error(`emulator: ${uid}: ${res.status}`);
        if (!uids.has(uid)) made.firebase_users.push(`${project}/${uid}`);
        uids.add(uid);
        return unsignedIdToken(project, uid);
      },
      async close() {
        for (const uid of uids) {
          await fetch(`${base}/accounts:delete`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ localId: uid }),
          }).catch(() => undefined);
        }
      },
    };
  }
  const json = JSON.parse(readFileSync(arg, 'utf8')) as { project_id: string };
  const credential = cert(json as Parameters<typeof cert>[0]);
  const app = initializeApp({ credential, projectId: json.project_id }, `full-${label}-${STAMP}`);
  const auth = getAuth(app);
  return {
    project: json.project_id,
    async idToken(uid) {
      if (!uids.has(uid)) made.firebase_users.push(`${json.project_id}/${uid}`);
      uids.add(uid);
      const customToken = await auth.createCustomToken(uid);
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
      if (!idToken) throw new Error(`Google gave no ID token for ${uid} (${res.status})`);
      return idToken;
    },
    async close() {
      for (const uid of uids) await auth.deleteUser(uid).catch(() => undefined);
      await deleteApp(app);
    },
  };
}

interface Session {
  access: string;
  refresh: string;
  account: string;
}

async function signIn(fb: Firebase, uid: string, clientApp: string, who: string): Promise<Session> {
  const exchange = async () =>
    call('POST', '/v1/auth/exchange', {
      body: { id_token: await fb.idToken(uid), client_app: clientApp },
    });
  let r = await exchange();
  // The sign-in limit (per IP, per minute) can catch two runs close together: wait it out once.
  const wait = Number(r.body?.error?.details?.retry_after_seconds ?? 0);
  if (r.status === 429 && wait > 0 && wait <= 90) {
    console.log(`      (sign-in limit reached: waiting ${wait} s)`);
    await new Promise((done) => setTimeout(done, (wait + 1) * 1000));
    r = await exchange();
  }
  expectStatus(r, 200, `${who} signs in (${clientApp})`);
  expect(r.body.token_type === 'Bearer' && r.body.expires_in === 900, 'token_type, expires_in');
  if (!made.accounts.some((x) => x.account_id === r.body.account_id)) {
    made.accounts.push({
      who,
      client_app: clientApp,
      account_id: r.body.account_id,
      deleted: false,
    });
  }
  return { access: r.body.access_token, refresh: r.body.refresh_token, account: r.body.account_id };
}

// ---------------------------------------------------------------------------------------------
// Days and test data.

const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Phones and birth dates differ on every run, so people left archived by an earlier run never
// match this one.
const digits = String(STAMP).slice(-8);
const dd = String((STAMP % 27) + 1).padStart(2, '0');
const PHONE = {
  father1: `010${digits}`,
  father3: `011${digits}`,
  father7: `012${digits}`,
  mother4: `015${digits}`,
  wrong: `0128${digits.slice(1)}`,
  unknown: `0127${digits.slice(1)}`,
  writer: `0122${digits.slice(1)}`,
  writerMother: `0100${digits.slice(1)}`,
};
const BIRTH = {
  p1: `2015-03-${dd}`,
  p2: `2017-01-${dd}`,
  p4: `2015-09-${dd}`,
  twins: `2016-05-${dd}`,
  unknown: `2013-01-${dd}`,
  writer: `2013-03-${dd}`,
};
const REF = {
  service: `${RUN}-svc`,
  cls: `${RUN}-class`,
  missingCls: `${RUN}-class-9z`,
  p1: `${RUN}-p1`,
  p2: `${RUN}-p2`,
  p3: `${RUN}-p3`,
  p4: `${RUN}-p4`,
  t1: `${RUN}-t1`,
  t2: `${RUN}-t2`,
  servant: `${RUN}-sv`,
  admin: `${RUN}-adm`,
  later: `${RUN}-p-later`,
  notYet: `${RUN}-p-not-yet`,
  aServant: `${RUN}-a-sv`,
  aPriest: `${RUN}-a-priest`,
  uidServant: `${RUN}-servant`,
  uidAdmin: `${RUN}-admin`,
  uidEarly: `${RUN}-uid-early`,
};
const SERVICE_NAME = `خدمة اختبار ${RUN}`;
const CLASS_NAME = `فصل اختبار ${RUN}`;
const SERVANT_NAME = 'بيشوي سمير حنا';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

const firstName = (name: string) => name.trim().split(/\s+/)[0]!;

/** Marks every core item of a day at its target; returns the last answer. */
async function completeDay(token: string, profileId: string, day: string): Promise<Reply> {
  const read = await call('GET', `/v1/profiles/${profileId}/days/${day}`, { token });
  expectStatus(read, 200, 'read the day');
  let last = read;
  for (const item of read.body.items as { key: string; core: boolean; target: number }[]) {
    if (!item.core) continue;
    last = await call('POST', `/v1/profiles/${profileId}/days/${day}/marks`, {
      token,
      body: { op_id: randomUUID(), item: item.key, value: item.target },
    });
    expectStatus(last, 200, `mark ${item.key}`);
  }
  return last;
}

// ---------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  const today = cairoToday();
  const T0 = new Date().toISOString();
  const later = () => new Date(Date.now() + 1000).toISOString();
  const makhdoum = firebase(makhdoumKeyArg!, 'makhdoum');
  const churchAdmin = churchAdminKeyArg ? firebase(churchAdminKeyArg, 'church-admin') : null;
  const withIntegration = INTEGRATION_KEY !== '';

  // The accounts of this run: a guardian (A), a second guardian (B), a person on her own (C),
  // and with Church Admin, a girl who writes her profile from the class link (D).
  let a: Session | undefined;
  let b: Session | undefined;
  let c: Session | undefined;
  let d: Session | undefined;
  let servant: Session | undefined;
  let admin: Session | undefined;
  let adminChurch: string | undefined;
  /** The dashboard's routes about one church (S-106). */
  const inChurch = (path: string) =>
    `${path}${path.includes('?') ? '&' : '?'}church=${need(adminChurch, "the run's church")}`;
  let mina = '';
  let mariam = '';
  let programId = '';
  let p1 = '';
  let selfProfile = '';
  let selfDevice = '';
  let servantProfile = '';
  let cohortId = '';
  const restore: (() => Promise<void>)[] = [];

  try {
    // 1. Health -----------------------------------------------------------------------------
    await step('health', async () => {
      const r = await call('GET', '/health');
      expectStatus(r, 200, 'health');
      expect(r.body?.database === 'up', `database ${JSON.stringify(r.body?.database)}`);
      return `version ${String(r.body?.version).slice(0, 12)}, database up`;
    });

    // 2. Sign-in and the session ------------------------------------------------------------
    await step('sign-in: a real ID token for a makhdoum-app session', async () => {
      a = await signIn(makhdoum, `${RUN}-guardian`, 'makhdoum-app', 'guardian A');
      return `account ${a.account.slice(0, 8)}…`;
    });
    await step('sign-in refusals: a bad token, an unknown app, another project', async () => {
      const bad = await call('POST', '/v1/auth/exchange', {
        body: { id_token: 'this-is-not-a-firebase-id-token', client_app: 'makhdoum-app' },
      });
      expectError(bad, 401, 'unauthenticated', 'a bad ID token');
      const token = await makhdoum.idToken(`${RUN}-guardian`);
      const app = await call('POST', '/v1/auth/exchange', {
        body: { id_token: token, client_app: 'unknown-app' },
      });
      expectStatus(app, 422, 'an unknown client_app');
      // When both apps share one Firebase project on this server (a temporary switch for this
      // test), the guardian's account already exists and Church Admin rightly opens it; the
      // refusal to check is then a user who never signed in anywhere and was never synced.
      if (churchAdmin && churchAdmin.project === makhdoum.project) {
        const fresh = await churchAdmin.idToken(`${RUN}-never-synced`);
        const never = await call('POST', '/v1/auth/exchange', {
          body: { id_token: fresh, client_app: 'church-admin' },
        });
        expectError(never, 403, 'user_not_provisioned', 'a user Church Admin never synced');
        return '401, 422, 403 user_not_provisioned';
      }
      const other = await call('POST', '/v1/auth/exchange', {
        body: { id_token: token, client_app: 'church-admin' },
      });
      expectError(other, 401, 'unauthenticated', "a token of another app's project");
      return '401, 422, 401';
    });
    await step('refresh rotates the pair', async () => {
      const s = need(a, 'the session');
      const r = await call('POST', '/v1/auth/refresh', { body: { refresh_token: s.refresh } });
      expectStatus(r, 200, 'refresh');
      expect(r.body.refresh_token !== s.refresh, 'the refresh token did not change');
      s.access = r.body.access_token;
      s.refresh = r.body.refresh_token;
      return 'new pair';
    });

    // 3. Profiles ---------------------------------------------------------------------------
    await step('profiles: none yet, and 401 without a token', async () => {
      const s = need(a, 'the session');
      const none = await call('GET', '/v1/profiles', { token: s.access });
      expectStatus(none, 200, 'list');
      expect(same(none.body, { items: [], next_cursor: null }), `not empty: ${said(none)}`);
      const anon = await call('GET', '/v1/profiles');
      expectError(anon, 401, 'unauthenticated', 'no token');
      return 'empty, 401';
    });
    await step('two test children (development route), op_id replay, 422', async () => {
      const s = need(a, 'the session');
      const op = randomUUID();
      const body = {
        op_id: op,
        display_name: 'مينا عادل',
        stage: 'primary',
        role: 'guardian',
        birth_date: '2015-03-14',
        gender: 'male',
      };
      const first = await call('POST', '/v1/dev/profiles', { token: s.access, body });
      expectStatus(first, 201, 'create');
      expect(first.body.id === op && first.body.stage === 'primary', `profile ${said(first)}`);
      mina = first.body.id;
      programId = first.body.program_id;
      made.profiles.push({ who: 'A', id: mina, how: 'dev route' });
      const again = await call('POST', '/v1/dev/profiles', { token: s.access, body });
      expect(same(again.body, first.body), 'the replay differs');
      const second = await call('POST', '/v1/dev/profiles', {
        token: s.access,
        body: { op_id: randomUUID(), display_name: 'مريم عادل', stage: 'prep', role: 'guardian' },
      });
      expectStatus(second, 201, 'second child');
      mariam = second.body.id;
      made.profiles.push({ who: 'A', id: mariam, how: 'dev route' });
      const invalid = await call('POST', '/v1/dev/profiles', {
        token: s.access,
        body: { op_id: 'not-a-uuid', display_name: 'م', stage: 'kindergarten', role: 'guardian' },
      });
      expectStatus(invalid, 422, 'invalid fields');
      const list = await call('GET', '/v1/profiles', { token: s.access });
      const stages = (list.body.items as { stage: string }[]).map((p) => p.stage).sort();
      expect(stages.join() === 'prep,primary', `stages ${stages.join()}`);
      return `features ${first.body.features}`;
    });

    // 4. Program ----------------------------------------------------------------------------
    await step('program: ETag, 304, 404', async () => {
      const s = need(a, 'the session');
      const id = need(programId, 'the program');
      const r = await call('GET', `/v1/programs/${id}`, { token: s.access });
      expectStatus(r, 200, 'program');
      expect(r.body.stage === 'primary' && r.body.items.length > 0, 'program content');
      const etag = r.headers.get('etag') ?? '';
      expect(/^"pv-/.test(etag), `etag ${etag}`);
      const cached = await call('GET', `/v1/programs/${id}`, {
        token: s.access,
        headers: { 'If-None-Match': etag },
      });
      expectStatus(cached, 304, 'If-None-Match');
      const unknown = await call('GET', `/v1/programs/${randomUUID()}`, { token: s.access });
      expectStatus(unknown, 404, 'unknown program');
      return `${r.body.items.length} items, 304, 404`;
    });

    // 5. A day in the notebook --------------------------------------------------------------
    await step("today's day: empty, then complete", async () => {
      const s = need(a, 'the session');
      const id = need(mina, 'the child');
      const empty = await call('GET', `/v1/profiles/${id}/days/${today}`, { token: s.access });
      expectStatus(empty, 200, 'day');
      expect(empty.body.day === today && empty.body.editable === true, 'editable today');
      expect(empty.body.complete === false, 'not complete yet');
      expect(
        (empty.body.items as { value: number }[]).every((i) => i.value === 0),
        'items not at 0',
      );
      const done = await completeDay(s.access, id, today);
      expect(done.body.complete === true, `not complete after the core items ${said(done)}`);
      expect(done.body.progress.streak === 1, `streak ${done.body.progress.streak}`);
      expect(
        done.body.progress.tree?.stage === 1,
        `tree ${JSON.stringify(done.body.progress.tree)}`,
      );
      const read = await call('GET', `/v1/profiles/${id}/days/${today}`, { token: s.access });
      expect(same(read.body, done.body), 'the read differs from the last mark');
      return `${empty.body.items.length} items, complete, streak 1, tree planted`;
    });
    await step('marks: op_id replay, cap, refusals', async () => {
      const s = need(a, 'the session');
      const id = need(mina, 'the child');
      const url = `/v1/profiles/${id}/days/${today}/marks`;
      const day = await call('GET', `/v1/profiles/${id}/days/${today}`, { token: s.access });
      const items = day.body.items as {
        key: string;
        type: string;
        core: boolean;
        target: number;
      }[];
      const check = items.find((i) => !i.core && i.type === 'check') ?? items[0]!;
      const op = randomUUID();
      const mark = { op_id: op, item: check.key, value: 1 };
      const first = await call('POST', url, { token: s.access, body: mark });
      const retry = await call('POST', url, { token: s.access, body: mark });
      expectStatus(retry, 200, 'replay');
      expect(same(retry.body, first.body), 'the replay differs');
      const count = items.find((i) => i.type === 'count' && !i.core);
      if (count) {
        const capped = await call('POST', url, {
          token: s.access,
          body: { op_id: randomUUID(), item: count.key, value: count.target * 10 },
        });
        const item = capped.body.items.find((i: { key: string }) => i.key === count.key);
        expect(item?.value === count.target, `not capped: ${JSON.stringify(item)}`);
      }
      const outside = await call('POST', url, {
        token: s.access,
        body: { op_id: randomUUID(), item: 'no_such_item', value: 1 },
      });
      expectStatus(outside, 422, 'an item not in the day');
      const negative = await call('POST', url, {
        token: s.access,
        body: { op_id: randomUUID(), item: check.key, value: -1 },
      });
      expectStatus(negative, 422, 'a negative value');
      const past = await call('POST', `/v1/profiles/${id}/days/${addDays(today, -2)}/marks`, {
        token: s.access,
        body: { op_id: randomUUID(), item: check.key, value: 1 },
      });
      expectStatus(past, 409, 'a day past the late-mark window');
      const future = await call('GET', `/v1/profiles/${id}/days/${addDays(today, 1)}`, {
        token: s.access,
      });
      expectStatus(future, 422, 'a future day');
      const other = await call(
        'GET',
        `/v1/profiles/${need(mariam, 'the second child')}/days/${today}`,
        { token: s.access },
      );
      expect(
        (other.body.items as { value: number }[]).every((i) => i.value === 0),
        "the other child's day was touched",
      );
      return `replay same, ${count ? 'capped, ' : ''}422, 422, 409, 422, separate`;
    });

    // 6. Rule, sacraments, late mark --------------------------------------------------------
    await step('rule, sacraments and a late mark on yesterday', async () => {
      const s = need(a, 'the session');
      const id = need(mina, 'the child');
      const rule = await call('GET', `/v1/profiles/${id}/rule`, { token: s.access });
      expectStatus(rule, 200, 'rule');
      expect(rule.body.source === 'program' && rule.body.weekdays.length === 7, 'default rule');
      const sac = (kind: string, date: string) =>
        call('POST', `/v1/profiles/${id}/sacraments`, {
          token: s.access,
          body: { op_id: randomUUID(), kind, date },
        });
      expectStatus(await sac('communion', addDays(today, -6)), 200, 'communion');
      const confession = await sac('confession', today);
      expect(
        confession.body.last_confession === today &&
          confession.body.last_communion === addDays(today, -6),
        `sacraments ${said(confession)}`,
      );
      expectStatus(await sac('confession', addDays(today, -1)), 422, 'a confession for yesterday');
      const yesterday = addDays(today, -1);
      const yDay = await call('GET', `/v1/profiles/${id}/days/${yesterday}`, { token: s.access });
      const item = (yDay.body.items as { key: string }[])[0]!.key;
      const late = await call('POST', `/v1/profiles/${id}/days/${yesterday}/marks`, {
        token: s.access,
        body: { op_id: randomUUID(), item, value: 1 },
      });
      expectStatus(late, 200, 'late mark');
      expect(late.body.day === yesterday && late.body.editable === true, 'yesterday editable');
      return 'program rule, communion, confession, 422, late mark';
    });

    // 7. Progress, week strip, account screen, medals ---------------------------------------
    await step('progress, the week strip, the account screen, medals', async () => {
      const s = need(a, 'the session');
      const id = need(mina, 'the child');
      const progress = await call('GET', `/v1/profiles/${id}/progress`, { token: s.access });
      const day = await call('GET', `/v1/profiles/${id}/days/${today}`, { token: s.access });
      expect(same(progress.body, day.body.progress), 'progress differs from the day block');
      const week = await call(
        'GET',
        `/v1/profiles/${id}/days?from=${addDays(today, -6)}&to=${today}`,
        { token: s.access },
      );
      expect(week.body.items.length === 7, `week ${said(week)}`);
      expect(
        same(week.body.items[6], { day: today, complete: true, marked: true }),
        `today in the strip ${JSON.stringify(week.body.items[6])}`,
      );
      const about = await call('GET', `/v1/profiles/${id}/about`, { token: s.access });
      expectStatus(about, 200, 'about');
      expect(about.body.display_name === 'مينا عادل', 'about name');
      const medals = await call('GET', `/v1/profiles/${id}/medals`, { token: s.access });
      expectStatus(medals, 200, 'medals');
      expect(Array.isArray(medals.body.earned) && medals.body.locked.length > 0, 'medals lists');
      return `streak ${progress.body.streak}, ${medals.body.locked.length} medals locked`;
    });

    // 8. PIN --------------------------------------------------------------------------------
    await step('PIN: set, locked on another session, wrong, unlock, removed', async () => {
      const s = need(a, 'the session');
      const id = need(mariam, 'the second child');
      const set = await call('PUT', `/v1/profiles/${id}/pin`, {
        token: s.access,
        body: { op_id: randomUUID(), pin: '2468' },
      });
      expect(set.body?.pin_protected === true, `set ${said(set)}`);
      const phone = await signIn(makhdoum, `${RUN}-guardian`, 'makhdoum-app', 'guardian A');
      const locked = await call('GET', `/v1/profiles/${id}/days/${today}`, { token: phone.access });
      expectError(locked, 403, 'profile_locked', 'locked on the other phone');
      const wrong = await call('POST', `/v1/profiles/${id}/unlock`, {
        token: phone.access,
        body: { pin: '1111' },
      });
      expectStatus(wrong, 403, 'wrong PIN');
      const right = await call('POST', `/v1/profiles/${id}/unlock`, {
        token: phone.access,
        body: { pin: '2468' },
      });
      expectStatus(right, 200, 'unlock');
      const off = await call('PUT', `/v1/profiles/${id}/pin`, {
        token: s.access,
        body: { op_id: randomUUID(), pin: null },
      });
      expect(off.body?.pin_protected === false, `remove ${said(off)}`);
      return `tries_before_lock ${wrong.body?.error?.details?.tries_before_lock}`;
    });

    // 9. Devices, reminders, preferences ----------------------------------------------------
    await step('a device: registered, removed', async () => {
      const s = need(a, 'the session');
      const device = await call('POST', '/v1/devices', {
        token: s.access,
        body: { op_id: randomUUID(), push_token: `${RUN}-push-token-a`, platform: 'android' },
      });
      expectStatus(device, 200, 'register');
      const removed = await call('DELETE', `/v1/devices/${device.body.id}`, { token: s.access });
      expectStatus(removed, 204, 'remove');
      return '200, 204';
    });
    await step('item reminders: read, changed, 422', async () => {
      const s = need(a, 'the session');
      const id = need(mina, 'the child');
      const read = await call('GET', `/v1/profiles/${id}/item-reminders`, { token: s.access });
      const items = read.body.items as { key: string }[];
      expect(items.length >= 2, `reminders ${said(read)}`);
      const [one, two] = [items[0]!, items[1]!];
      const set = await call('PUT', `/v1/profiles/${id}/item-reminders`, {
        token: s.access,
        body: {
          op_id: randomUUID(),
          items: [
            { key: one.key, enabled: true, time: '07:00' },
            { key: two.key, enabled: false },
          ],
        },
      });
      const changed = set.body.items.find((i: { key: string }) => i.key === one.key);
      expect(changed?.time === '07:00' && changed.enabled === true, `set ${said(set)}`);
      const off = set.body.items.find((i: { key: string }) => i.key === two.key);
      expect(off?.enabled === false, `${two.key} still on`);
      const bad = await call('PUT', `/v1/profiles/${id}/item-reminders`, {
        token: s.access,
        body: { op_id: randomUUID(), items: [{ key: 'no_such_item', enabled: true }] },
      });
      expectStatus(bad, 422, 'an item the stage does not offer');
      return `${items.length} items`;
    });
    await step('notification preferences: read, changed, 422', async () => {
      const s = need(a, 'the session');
      const id = need(mina, 'the child');
      const read = await call('GET', `/v1/profiles/${id}/notification-prefs`, { token: s.access });
      expect(read.body.items.length > 0, `prefs ${said(read)}`);
      const set = await call('PUT', `/v1/profiles/${id}/notification-prefs`, {
        token: s.access,
        body: {
          op_id: randomUUID(),
          items: [
            { kind: 'tree_reminder', enabled: true, time: '21:00' },
            { kind: 'medal', enabled: false },
          ],
        },
      });
      const tree = set.body.items.find((i: { kind: string }) => i.kind === 'tree_reminder');
      expect(tree?.time === '21:00' && tree.enabled === true, `set ${said(set)}`);
      const bad = await call('PUT', `/v1/profiles/${id}/notification-prefs`, {
        token: s.access,
        body: {
          op_id: randomUUID(),
          items: [{ kind: 'tree_reminder', enabled: true, time: '21:30' }],
        },
      });
      expectStatus(bad, 422, 'a time off the hour');
      return `${read.body.items.length} kinds`;
    });

    // 10. Church Admin's backend: the sync --------------------------------------------------
    if (withIntegration) {
      await step('integration: 401 without the key and with a wrong one', async () => {
        const none = await call('PUT', `/v1/integration/people/${REF.p1}`, {
          body: { name: 'مينا عادل فهيم', updated_at: T0 },
        });
        expectStatus(none, 401, 'no key');
        const wrong = await call('GET', '/v1/integration/counts', {
          headers: integrationHeaders('wrong'),
        });
        expectStatus(wrong, 401, 'a wrong key');
        return '401, 401';
      });
      await step(
        'integration: a service, a class, people, memberships, a servant, users',
        async () => {
          const svc = await sync(`cohorts/${REF.service}`, {
            name: SERVICE_NAME,
            kind: 'service',
            updated_at: T0,
          });
          expectStatus(svc, 200, 'service');
          made.integration.cohorts.push(REF.service);
          const cls = await sync(`cohorts/${REF.cls}`, {
            name: CLASS_NAME,
            kind: 'class',
            parent_ref: REF.service,
            study_year: 4,
            updated_at: T0,
          });
          expect(
            same(cls.body, { ref: REF.cls, applied: true, state: 'active' }),
            `class ${said(cls)}`,
          );
          made.integration.cohorts.push(REF.cls);
          const person = (ref: string, body: object) => {
            if (!made.integration.people.includes(ref)) made.integration.people.push(ref);
            return sync(`people/${ref}`, { updated_at: T0, ...body });
          };
          const mina1 = {
            name: 'مينا عادل فهيم',
            gender: 'male',
            birth_date: BIRTH.p1,
            study_year: 4,
            family_ref: `${RUN}-fam1`,
            phones: { self: [], father: [PHONE.father1], mother: [] },
          };
          const first = await person(REF.p1, mina1);
          expect(
            same(first.body, { person_ref: REF.p1, applied: true, state: 'active' }),
            `person ${said(first)}`,
          );
          const again = await person(REF.p1, mina1);
          expect(again.body?.applied === false, `a repeat applied ${said(again)}`);
          await person(REF.p2, {
            ...mina1,
            name: 'مريم عادل فهيم',
            gender: 'female',
            birth_date: BIRTH.p2,
            study_year: 2,
            phones: {},
          });
          await person(REF.p3, {
            ...mina1,
            name: 'كيرلس نبيل سمعان',
            family_ref: `${RUN}-fam2`,
            phones: { father: [PHONE.father3] },
          });
          await person(REF.p4, {
            ...mina1,
            name: 'جورج سامي لبيب',
            family_ref: `${RUN}-fam3`,
            birth_date: BIRTH.p4,
            phones: { mother: [PHONE.mother4] },
          });
          const twins = {
            gender: 'male',
            birth_date: BIRTH.twins,
            family_ref: `${RUN}-fam7`,
            study_year: 3,
            phones: { father: [PHONE.father7] },
          };
          await person(REF.t1, { ...twins, name: 'ماركس عادل جرجس' });
          await person(REF.t2, { ...twins, name: 'مارقص عادل جرجس' });
          const sv = await person(REF.servant, {
            name: SERVANT_NAME,
            gender: 'male',
            study_year: null,
            family_ref: null,
            phones: {},
          });
          expectStatus(sv, 200, 'servant person');
          for (const ref of [REF.p1, REF.p2, REF.p3, REF.p4]) {
            const m = await sync(`assignments/m-${ref}`, {
              kind: 'membership',
              person_ref: ref,
              cohort_ref: REF.cls,
              updated_at: T0,
            });
            expectStatus(m, 200, `membership of ${ref}`);
            made.integration.assignments.push(`m-${ref}`);
          }
          const role = await sync(`assignments/${REF.aServant}`, {
            kind: 'servant',
            person_ref: REF.servant,
            cohort_ref: REF.cls,
            scope: { gender: null, study_year: null },
            permissions: ['view', 'set_rule'],
            updated_at: T0,
          });
          expect(
            same(role.body, { ref: REF.aServant, applied: true, state: 'active' }),
            `servant role ${said(role)}`,
          );
          made.integration.assignments.push(REF.aServant);
          const early = await sync(`users/${REF.uidEarly}`, {
            person_ref: REF.later,
            state: 'approved',
            updated_at: T0,
          });
          expectStatus(early, 202, 'a user whose person has not arrived');
          made.integration.users.push(REF.uidEarly);
          const user = await sync(`users/${REF.uidServant}`, {
            person_ref: REF.servant,
            email: `${RUN}-servant@example.test`,
            state: 'approved',
            updated_at: T0,
          });
          expect(
            same(user.body, { uid: REF.uidServant, applied: true, state: 'provisioned' }),
            `servant user ${said(user)}`,
          );
          made.integration.users.push(REF.uidServant);
          return '2 cohorts, 7 people, 4 memberships, a servant, 2 users';
        },
      );

      // 11. Joining (the makhdoum app) ------------------------------------------------------
      await step('join: linked at once, the sibling offered, pending, not found', async () => {
        const s = need(a, 'the session');
        const linked = await call('POST', '/v1/profiles/join', {
          token: s.access,
          body: {
            op_id: randomUUID(),
            name: 'مينا عادل فهيم',
            birth_date: BIRTH.p1,
            phone: PHONE.father1,
          },
        });
        expect(
          linked.body?.outcome === 'linked' && typeof linked.body.profile_id === 'string',
          `linked ${said(linked)}`,
        );
        p1 = linked.body.profile_id;
        made.profiles.push({ who: 'A', id: p1, how: `join ${REF.p1}` });
        const suggestions = await call('GET', '/v1/profiles/suggestions', { token: s.access });
        const offered = suggestions.body?.items as
          { id: string; first_name: string; sibling_of: string }[] | undefined;
        const sister = offered?.find((i) => i.first_name === 'مريم' && i.sibling_of === p1);
        expect(sister, `no sibling offered ${said(suggestions)}`);
        const accepted = await call('POST', `/v1/profiles/suggestions/${sister.id}/accept`, {
          token: s.access,
          body: { op_id: randomUUID() },
        });
        expect(accepted.body?.outcome === 'linked', `sibling ${said(accepted)}`);
        made.profiles.push({ who: 'A', id: accepted.body.profile_id, how: `sibling ${REF.p2}` });
        const pending = await call('POST', '/v1/profiles/join', {
          token: s.access,
          body: {
            op_id: randomUUID(),
            name: 'كيرلس نبيل سمعان',
            birth_date: BIRTH.p1,
            phone: PHONE.wrong,
          },
        });
        expect(
          pending.body?.outcome === 'pending' && pending.body.profile_id === null,
          `pending ${said(pending)}`,
        );
        const unknown = await call('POST', '/v1/profiles/join', {
          token: s.access,
          body: {
            op_id: randomUUID(),
            name: 'بولا ماجد عزيز',
            birth_date: BIRTH.unknown,
            phone: PHONE.unknown,
          },
        });
        expect(
          same(unknown.body, {
            outcome: 'not_found',
            profile_id: null,
            request_id: null,
            choices: null,
          }),
          `not found ${said(unknown)}`,
        );
        const mine = await call('GET', '/v1/profiles/join-requests', { token: s.access });
        expectStatus(mine, 200, 'my requests');
        return `linked, sibling, pending, not found; ${mine.body.items.length} requests listed`;
      });
      await step('twins: which one, then the answer links', async () => {
        b = await signIn(makhdoum, `${RUN}-guardian2`, 'makhdoum-app', 'guardian B');
        const entry = { name: 'مارقس عادل جرجس', birth_date: BIRTH.twins, phone: PHONE.father7 };
        const asked = await call('POST', '/v1/profiles/join', {
          token: b.access,
          body: { op_id: randomUUID(), ...entry },
        });
        expect(asked.body?.outcome === 'which_one', `asked ${said(asked)}`);
        const choices = [...(asked.body.choices as string[])].sort().join();
        expect(choices === ['ماركس', 'مارقص'].sort().join(), `choices ${choices}`);
        const answered = await call('POST', '/v1/profiles/join', {
          token: b.access,
          body: { op_id: randomUUID(), ...entry, choice: 'مارقص' },
        });
        expect(answered.body?.outcome === 'linked', `answered ${said(answered)}`);
        made.profiles.push({ who: 'B', id: answered.body.profile_id, how: `join ${REF.t2}` });
        return 'which_one, linked';
      });
      await step("another account's profile is refused", async () => {
        const s = need(b, 'the second guardian');
        const r = await call('GET', `/v1/profiles/${need(mina, 'the child')}/days/${today}`, {
          token: s.access,
        });
        expectError(r, 403, 'forbidden', "another account's profile");
        return '403';
      });

      // 12. The linked profile's screens ----------------------------------------------------
      await step('the inbox: the link notice, then read', async () => {
        const s = need(a, 'the session');
        const id = need(p1, 'the linked child');
        let items: { id: string; kind: string }[] = [];
        const deadline = Date.now() + 20_000;
        while (Date.now() < deadline && items.length === 0) {
          const r = await call('GET', `/v1/profiles/${id}/inbox`, { token: s.access });
          items = r.body?.items ?? [];
          if (items.length === 0) await new Promise((done) => setTimeout(done, 500));
        }
        expect(items.length > 0, 'no notice arrived in 20 seconds');
        const read = await call('POST', `/v1/profiles/${id}/inbox/${items[0]!.id}/read`, {
          token: s.access,
          body: { op_id: randomUUID() },
        });
        expect(read.body?.read_at, `read ${said(read)}`);
        return `${items.length} item(s), first ${items[0]!.kind}, read`;
      });
      await step('the linked child: about, followers, board, shelf', async () => {
        const s = need(a, 'the session');
        const id = need(p1, 'the linked child');
        const about = await call('GET', `/v1/profiles/${id}/about`, { token: s.access });
        expectStatus(about, 200, 'about');
        const followers = await call('GET', `/v1/profiles/${id}/followers`, { token: s.access });
        expect(Array.isArray(followers.body?.items), `followers ${said(followers)}`);
        const board = await call('GET', `/v1/profiles/${id}/leaderboard?period=year`, {
          token: s.access,
        });
        expect(
          board.body?.study_year === 4 && board.body.period === 'year' && board.body.rules,
          `board ${said(board)}`,
        );
        const shelf = await call('GET', `/v1/profiles/${id}/library`, { token: s.access });
        expect(Array.isArray(shelf.body?.items), `shelf ${said(shelf)}`);
        return (
          `classes ${about.body.classes?.length}, followers ${followers.body.items.length}, ` +
          `board ${board.body.items.length}, shelf ${shelf.body.items.length}`
        );
      });
      await step('edit requests: asked, one at a time, withdrawn, listed', async () => {
        const s = need(a, 'the session');
        const id = need(p1, 'the linked child');
        const asked = await call('POST', `/v1/profiles/${id}/edit-requests`, {
          token: s.access,
          body: {
            op_id: randomUUID(),
            changes: { study_year: 5, father_phone: '01112345678' },
            note: 'نجحت وطلعت خامسة',
          },
        });
        expect(asked.body?.state === 'pending', `asked ${said(asked)}`);
        const busy = await call('POST', `/v1/profiles/${id}/edit-requests`, {
          token: s.access,
          body: { op_id: randomUUID(), changes: { study_year: 6 } },
        });
        expectStatus(busy, 409, 'a second request while one waits');
        const withdrawn = await call(
          'POST',
          `/v1/profiles/${id}/edit-requests/${asked.body.id}/withdraw`,
          { token: s.access, body: { op_id: randomUUID() } },
        );
        expect(withdrawn.body?.state === 'withdrawn', `withdrawn ${said(withdrawn)}`);
        const mine = await call('GET', `/v1/profiles/${id}/edit-requests`, { token: s.access });
        expect(mine.body?.items?.[0]?.state === 'withdrawn', `list ${said(mine)}`);
        return 'pending, 409, withdrawn';
      });

      // 13. Church Admin's backend: sacraments, reconciliation, counts, ping ----------------
      await step('integration: sacrament dates, reconcile, counts, ping', async () => {
        const dates = await call('PUT', `/v1/integration/people/${REF.p1}/sacraments`, {
          headers: integrationHeaders(),
          body: { sacraments: [{ kind: 'confession', date: addDays(today, -3) }] },
        });
        expect(
          same(dates.body, { person_ref: REF.p1, added: 1, waiting: false }),
          `dates ${said(dates)}`,
        );
        const early = await call('PUT', `/v1/integration/people/${REF.notYet}/sacraments`, {
          headers: integrationHeaders(),
          body: { sacraments: [{ kind: 'communion', date: addDays(today, -2) }] },
        });
        expectStatus(early, 202, 'dates kept until the person arrives');
        made.left_on_server.push(`waiting sacrament dates for person_ref ${REF.notYet}`);
        const run = await call('POST', '/v1/integration/reconcile', {
          headers: integrationHeaders(),
          body: {
            run_id: randomUUID(),
            kind: 'cohort',
            items: [
              { ref: REF.service, updated_at: T0 },
              { ref: REF.cls, updated_at: T0 },
              { ref: REF.missingCls, updated_at: T0 },
            ],
            last_page: true,
          },
        });
        expect(
          same(run.body?.missing, [REF.missingCls]) &&
            run.body.stale.length === 0 &&
            run.body.done === true,
          `reconcile ${said(run)}`,
        );
        made.left_on_server.push('one reconcile run (kind cohort)');
        const counts = await call('GET', '/v1/integration/counts', {
          headers: integrationHeaders(),
        });
        expect(counts.body?.cohorts >= 2 && counts.body.people >= 7, `counts ${said(counts)}`);
        const ping = await call('POST', '/v1/admin/integration/ping', {
          headers: integrationHeaders(),
        });
        expectStatus(ping, 200, 'ping');
        return (
          `reconcile extra ${run.body.extra?.length ?? 0}, counts ${JSON.stringify(counts.body)}, ` +
          `ping ${ping.body.status}`
        );
      });
    }

    // 14. Routes of the other apps refuse a makhdoum session --------------------------------
    await step(
      "Church Admin's and the dashboard's routes refuse a makhdoum session (403)",
      async () => {
        const s = need(a, 'the session');
        const id = randomUUID();
        const ref = REF.p1;
        const routes: [string, string][] = [
          ['GET', '/v1/cohorts'],
          ['GET', `/v1/cohorts/${id}/summary`],
          ['GET', `/v1/cohorts/${id}/link-requests`],
          ['POST', `/v1/cohorts/${id}/link-requests/approve-all`],
          ['POST', `/v1/cohorts/${id}/invite`],
          ['POST', `/v1/cohorts/${id}/encourage`],
          ['GET', `/v1/cohorts/${id}/edit-requests`],
          ['POST', `/v1/link-requests/${id}/approve`],
          ['POST', `/v1/link-requests/${id}/reject`],
          ['POST', `/v1/edit-requests/${id}/approve`],
          ['POST', `/v1/edit-requests/${id}/reject`],
          ['GET', `/v1/people/${ref}/summary`],
          ['GET', `/v1/people/${ref}/days?from=${addDays(today, -6)}&to=${today}`],
          ['GET', `/v1/people/${ref}/days/${today}`],
          ['GET', `/v1/people/${ref}/medals`],
          ['GET', `/v1/people/${ref}/rule`],
          ['PUT', `/v1/people/${ref}/rule`],
          ['PUT', `/v1/people/${ref}/level`],
          ['GET', '/v1/leaderboard?period=year'],
          ['GET', '/v1/library/books'],
          ['POST', '/v1/library/books'],
          ['DELETE', `/v1/library/books/${id}`],
          ['GET', '/v1/admin/features'],
          ['PUT', '/v1/admin/church/features/competitions'],
          ['PUT', '/v1/admin/stages/prep/features/competitions'],
          ['PUT', `/v1/admin/cohorts/${id}/features/competitions`],
          ['GET', '/v1/admin/settings/min_independent_study_year'],
          ['PUT', '/v1/admin/settings/min_independent_study_year'],
          ['GET', '/v1/admin/integrity'],
        ];
        const wrong: string[] = [];
        for (const [method, path] of routes) {
          const body =
            method === 'GET' || method === 'DELETE' ? undefined : { op_id: randomUUID() };
          const r = await call(method, path, { token: s.access, body });
          if (r.status !== 403) wrong.push(`${method} ${path} ${r.status}`);
        }
        expect(wrong.length === 0, `not refused: ${wrong.join('; ')}`);
        return `${routes.length} routes, all 403`;
      },
      'refusal',
    );
    await step(
      'what the makhdoum app may not do: claim-code 403, a wrong code 422, the last link 409, an unknown book 404',
      async () => {
        const s = need(a, 'the session');
        const code = await call('POST', `/v1/profiles/${need(mina, 'the child')}/claim-code`, {
          token: s.access,
          body: { op_id: randomUUID() },
        });
        expectError(code, 403, 'forbidden', 'a code from the makhdoum app');
        const claim = await call('POST', '/v1/profiles/claim', {
          token: s.access,
          body: { op_id: randomUUID(), code: 'ABCD-EFGH' },
        });
        expectStatus(claim, 422, 'a wrong code');
        if (!p1) return '403, 422';
        const last = await call('DELETE', `/v1/profiles/${p1}/links/${s.account}`, {
          token: s.access,
        });
        expectStatus(last, 409, 'the last link of a profile');
        const book = await call('POST', `/v1/profiles/${p1}/library/${randomUUID()}/reading`, {
          token: s.access,
          body: { op_id: randomUUID(), page: 1 },
        });
        expectStatus(book, 404, 'an unknown book');
        return '403, 422, 409, 404';
      },
      'refusal',
    );

    // 15. Church Admin and the dashboard ----------------------------------------------------
    if (churchAdmin && withIntegration) await churchAdminPart(churchAdmin);

    // 16. A person on her own: facts, photo, sign-out, account deletion ---------------------
    await step('her own account: a profile and a phone', async () => {
      c = await signIn(makhdoum, `${RUN}-self`, 'makhdoum-app', 'person C');
      const created = await call('POST', '/v1/dev/profiles', {
        token: c.access,
        body: {
          op_id: randomUUID(),
          display_name: 'مريم فادي',
          stage: 'university',
          role: 'self',
          birth_date: '2004-02-02',
          gender: 'female',
        },
      });
      expectStatus(created, 201, 'profile');
      selfProfile = created.body.id;
      made.profiles.push({ who: 'C', id: selfProfile, how: 'dev route' });
      const device = await call('POST', '/v1/devices', {
        token: c.access,
        body: { op_id: randomUUID(), push_token: `${RUN}-push-token-c`, platform: 'ios' },
      });
      expectStatus(device, 200, 'device');
      selfDevice = device.body.id;
      return 'university, ios';
    });
    await step('facts and the photo: set, read, image, removed, 422', async () => {
      const s = need(c, 'her session');
      const id = need(selfProfile, 'her profile');
      const facts = await call('PUT', `/v1/profiles/${id}/facts`, {
        token: s.access,
        body: { op_id: randomUUID(), married: true, marriage_date: '2024-06-01' },
      });
      expect(
        facts.body?.married === true && facts.body.marriage_date === '2024-06-01',
        `facts ${said(facts)}`,
      );
      const photo = await call('PUT', `/v1/profiles/${id}/photo?op_id=${randomUUID()}`, {
        token: s.access,
        raw: { contentType: 'image/jpeg', bytes: JPEG },
      });
      expect(
        photo.body?.content_type === 'image/jpeg' && photo.body.size === JPEG.length,
        `photo ${said(photo)}`,
      );
      const notJpeg = await call('PUT', `/v1/profiles/${id}/photo?op_id=${randomUUID()}`, {
        token: s.access,
        raw: { contentType: 'image/jpeg', bytes: new Uint8Array([1, 2, 3, 4]) },
      });
      expectStatus(notJpeg, 422, 'bytes that are not a JPEG');
      const read = await call('GET', `/v1/profiles/${id}/facts`, { token: s.access });
      expect(typeof read.body?.photo_updated_at === 'string', `facts ${said(read)}`);
      const image = await call('GET', `/v1/profiles/${id}/photo`, { token: s.access });
      expect(image.status === 200 && image.body?.bytes === JPEG.length, `image ${said(image)}`);
      const removed = await call('DELETE', `/v1/profiles/${id}/photo`, { token: s.access });
      expectStatus(removed, 204, 'photo removed');
      return 'married, photo, 422, image, 204';
    });
    await step('sign-out ends the session on the server; the account is deleted', async () => {
      const s = need(c, 'her session');
      const out = await call('POST', '/v1/auth/sign-out', {
        token: s.access,
        body: { op_id: randomUUID(), device_id: need(selfDevice, 'her device') },
      });
      expectStatus(out, 204, 'sign-out');
      const dead = await call('POST', '/v1/auth/refresh', { body: { refresh_token: s.refresh } });
      expectStatus(dead, 401, 'refresh after sign-out');
      const deleted = await call('DELETE', '/v1/account', {
        token: s.access,
        body: { op_id: randomUUID(), confirm: 'DELETE' },
      });
      expect(
        same(deleted.body, { profiles_deleted: 1, profiles_emptied: 0, profiles_left: 0 }),
        `deleted ${said(deleted)}`,
      );
      markDeleted(s.account);
      return 'signed out, refresh 401, account deleted with her profile';
    });

    // 17. Refresh reuse revokes the session -------------------------------------------------
    await step('refresh: a reused token revokes the whole session', async () => {
      const s = need(a, 'the session');
      const r = await call('POST', '/v1/auth/refresh', { body: { refresh_token: s.refresh } });
      expectStatus(r, 200, 'refresh');
      const old = s.refresh;
      s.refresh = r.body.refresh_token;
      const reuse = await call('POST', '/v1/auth/refresh', { body: { refresh_token: old } });
      expectStatus(reuse, 401, 'the old token reused');
      const after = await call('POST', '/v1/auth/refresh', { body: { refresh_token: s.refresh } });
      expectStatus(after, 401, 'the session after the reuse');
      return '200, 401, 401';
    });
  } finally {
    // Whatever failed above, the dashboard is put back and this run's data is removed.
    for (const undo of restore.splice(0).reverse()) await undo().catch(() => undefined);
    await cleanUp();
    await makhdoum.close();
    await churchAdmin?.close();
  }

  // -----------------------------------------------------------------------------------------
  // Church Admin (a servant, a priest) and the dashboard (core-admin).
  async function churchAdminPart(ca: Firebase): Promise<void> {
    await step('the servant signs in to Church Admin and opens his own profile', async () => {
      servant = await signIn(ca, REF.uidServant, 'church-admin', 'servant');
      const mine = await call('GET', '/v1/profiles', { token: servant.access });
      const own = mine.body?.items?.[0];
      expect(
        mine.body?.items?.length === 1 && own.role === 'self' && own.stage === 'servant',
        `profiles ${said(mine)}`,
      );
      servantProfile = own.id;
      const cohorts = await call('GET', '/v1/cohorts', { token: servant.access });
      const cls = (cohorts.body?.items as { id: string; ref: string }[] | undefined)?.find(
        (x) => x.ref === REF.cls,
      );
      expect(cls, `no class ${said(cohorts)}`);
      cohortId = cls.id;
      return 'servant profile, class found';
    });
    await step('the servant reviews the link requests: reject, approve all, approve', async () => {
      const s = need(servant, 'the servant');
      const cohort = need(cohortId, 'the class');
      const list = await call('GET', `/v1/cohorts/${cohort}/link-requests`, { token: s.access });
      expectStatus(list, 200, 'requests');
      const items = list.body.items as {
        id: string;
        state: string;
        tier: string;
        held: { person_ref: string }[];
      }[];
      const byRef = (ref: string) => items.find((i) => i.held.some((h) => h.person_ref === ref));
      const first = byRef(REF.p1);
      expect(
        first?.state === 'provisional' && first.tier === 'high',
        `p1 ${JSON.stringify(first)}`,
      );
      const sister = need(byRef(REF.p2), 'the sister request');
      const rejected = await call('POST', `/v1/link-requests/${sister.id}/reject`, {
        token: s.access,
        body: { op_id: randomUUID() },
      });
      expect(rejected.body?.state === 'rejected', `reject ${said(rejected)}`);
      const all = await call('POST', `/v1/cohorts/${cohort}/link-requests/approve-all`, {
        token: s.access,
        body: { op_id: randomUUID() },
      });
      expect(all.body?.approved >= 1, `approve all ${said(all)}`);
      const pending = need(byRef(REF.p3), 'the pending request');
      const approved = await call('POST', `/v1/link-requests/${pending.id}/approve`, {
        token: s.access,
        body: { op_id: randomUUID() },
      });
      expect(approved.body?.state === 'approved', `approve ${said(approved)}`);
      return `${items.length} requests: rejected, ${all.body.approved} approved, approved`;
    });
    await step('a class invite: joined inside the class; an altered one 422', async () => {
      const s = need(servant, 'the servant');
      const g = need(b, 'the second guardian');
      const invite = await call('POST', `/v1/cohorts/${need(cohortId, 'the class')}/invite`, {
        token: s.access,
        body: { op_id: randomUUID() },
      });
      expect(typeof invite.body?.token === 'string', `invite ${said(invite)}`);
      const entry = {
        name: 'جورج سامي لبيب',
        birth_date: BIRTH.p4,
        phone: PHONE.wrong,
        invite: invite.body.token as string,
      };
      const joined = await call('POST', '/v1/profiles/join', {
        token: g.access,
        body: { op_id: randomUUID(), ...entry },
      });
      expect(joined.body?.outcome === 'linked', `joined ${said(joined)}`);
      made.profiles.push({ who: 'B', id: joined.body.profile_id, how: `invite ${REF.p4}` });
      const bad = await call('POST', '/v1/profiles/join', {
        token: g.access,
        body: { op_id: randomUUID(), ...entry, invite: `${entry.invite}x` },
      });
      expectStatus(bad, 422, 'an altered invite');
      return 'linked, 422';
    });
    await step('a girl writes her own profile from the class link; it opens at once', async () => {
      const s = need(servant, 'the servant');
      d = await signIn(makhdoum, `${RUN}-writer`, 'makhdoum-app', 'person D');
      const invite = await call('POST', `/v1/cohorts/${need(cohortId, 'the class')}/invite`, {
        token: s.access,
        body: { op_id: randomUUID() },
      });
      const written = await call('POST', '/v1/profiles/join', {
        token: d.access,
        body: {
          op_id: randomUUID(),
          name: 'كاترين فادي لطيف',
          birth_date: BIRTH.writer,
          phone: PHONE.writer,
          gender: 'female',
          study_year: 8,
          mother_phone: PHONE.writerMother,
          invite: invite.body?.token,
        },
      });
      expect(written.body?.outcome === 'linked', `written ${said(written)}`);
      made.profiles.push({ who: 'D', id: written.body.profile_id, how: 'written from the link' });
      const mine = await call('GET', '/v1/profiles/join-requests', { token: d.access });
      expect(
        mine.body?.items?.[0]?.state === 'approved' && mine.body.items[0].source === 'written',
        `requests ${said(mine)}`,
      );
      return 'linked, approved, written';
    });
    await step('"I have a code": the servant opens his notebook in the makhdoum app', async () => {
      const s = need(servant, 'the servant');
      const g = need(a, 'guardian A');
      const code = await call(
        'POST',
        `/v1/profiles/${need(servantProfile, 'his profile')}/claim-code`,
        { token: s.access, body: { op_id: randomUUID() } },
      );
      expect(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code.body?.code ?? ''), `code ${said(code)}`);
      const claimed = await call('POST', '/v1/profiles/claim', {
        token: g.access,
        body: { op_id: randomUUID(), code: code.body.code },
      });
      expect(
        claimed.body?.profile_id === servantProfile && claimed.body.role === 'self',
        `claimed ${said(claimed)}`,
      );
      const reused = await call('POST', '/v1/profiles/claim', {
        token: need(b, 'guardian B').access,
        body: { op_id: randomUUID(), code: code.body.code },
      });
      expectStatus(reused, 422, 'a used code');
      const left = await call('DELETE', `/v1/profiles/${servantProfile}/links/${g.account}`, {
        token: g.access,
      });
      expectStatus(left, 204, 'my link removed');
      return 'code, claimed, 422, link removed';
    });
    await step('follow-up: the class, a person, his days and medals, followers', async () => {
      const s = need(servant, 'the servant');
      const cohort = need(cohortId, 'the class');
      const summary = await call('GET', `/v1/cohorts/${cohort}/summary`, { token: s.access });
      const row = summary.body?.items?.find((i: { person_ref: string }) => i.person_ref === REF.p1);
      expect(row?.linked === true, `class ${said(summary)}`);
      const person = await call('GET', `/v1/people/${REF.p1}/summary`, { token: s.access });
      expect(
        person.body?.linked === true && person.body.stage === 'primary',
        `person ${said(person)}`,
      );
      const nobody = await call('GET', `/v1/people/${RUN}-nobody/summary`, { token: s.access });
      expectError(nobody, 404, 'person_not_synced', 'a person not synced');
      const day = await call('GET', `/v1/people/${REF.p1}/days/${today}`, { token: s.access });
      expect(day.body?.day === today && day.body.editable === false, `day ${said(day)}`);
      const days = await call(
        'GET',
        `/v1/people/${REF.p1}/days?from=${addDays(today, -6)}&to=${today}`,
        { token: s.access },
      );
      expect(days.body?.items?.length === 7, `days ${said(days)}`);
      const medals = await call('GET', `/v1/people/${REF.p1}/medals`, { token: s.access });
      expect(Array.isArray(medals.body?.earned), `medals ${said(medals)}`);
      const followers = await call('GET', `/v1/profiles/${need(p1, 'the child')}/followers`, {
        token: need(a, 'guardian A').access,
      });
      const him = followers.body?.items?.find((f: { name: string }) => f.name === SERVANT_NAME);
      expect(him?.role === 'servant' && him.last_viewed_at, `followers ${said(followers)}`);
      return 'summary, person, 404, day, 7 days, medals, followers';
    });
    await step('the servant sets the rule and the level, and encourages', async () => {
      const s = need(servant, 'the servant');
      const rule = await call('GET', `/v1/people/${REF.p1}/rule`, { token: s.access });
      expect(rule.body?.source === 'program', `rule ${said(rule)}`);
      const weekdays = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        items: [{ key: 'bible', target: 3 }],
      }));
      const set = await call('PUT', `/v1/people/${REF.p1}/rule`, {
        token: s.access,
        body: { op_id: randomUUID(), effective_date: today, weekdays },
      });
      expect(
        set.body?.source === 'personal' && set.body.set_by?.name === SERVANT_NAME,
        `set ${said(set)}`,
      );
      const past = await call('PUT', `/v1/people/${REF.p1}/rule`, {
        token: s.access,
        body: { op_id: randomUUID(), effective_date: addDays(today, -1), weekdays },
      });
      expectStatus(past, 422, 'a rule that starts in the past');
      const level = await call('PUT', `/v1/people/${REF.p1}/level`, {
        token: s.access,
        body: { op_id: randomUUID(), level: 2, part: 1 },
      });
      expect(level.body?.level === 2 && level.body.part === 1, `level ${said(level)}`);
      const encouraged = await call(
        'POST',
        `/v1/cohorts/${need(cohortId, 'the class')}/encourage`,
        {
          token: s.access,
          body: {
            op_id: randomUUID(),
            person_refs: [REF.p1, `${REF.p4}x`],
            text: 'وحشتنا يا بطل',
          },
        },
      );
      expect(
        same(encouraged.body, {
          sent: [REF.p1],
          skipped: [{ person_ref: `${REF.p4}x`, reason: 'outside_assignment' }],
        }),
        `encourage ${said(encouraged)}`,
      );
      return 'rule, 422, level 2, encouraged';
    });
    await step('the priest adds a book; the child opens and finishes it; removed', async () => {
      const s = need(servant, 'the servant');
      const child = need(p1, 'the child');
      const g = need(a, 'guardian A');
      const book = {
        title: 'بستان الرهبان',
        author: 'آباء البرية',
        category: 'سير القديسين',
        pages: 240,
        drive_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
        stages: [],
        notify: false,
      };
      const notPriest = await call('POST', '/v1/library/books', {
        token: s.access,
        body: { op_id: randomUUID(), ...book },
      });
      expectStatus(notPriest, 403, 'a servant who is not the priest');
      const role = await sync(`assignments/${REF.aPriest}`, {
        kind: 'priest',
        person_ref: REF.servant,
        updated_at: T0,
      });
      expectStatus(role, 200, "the priest's role");
      made.integration.assignments.push(REF.aPriest);
      const added = await call('POST', '/v1/library/books', {
        token: s.access,
        body: { op_id: randomUUID(), ...book },
      });
      expect(added.body?.drive_file_id === '1AbCdEfGhIjKlMnOpQrStUvWxYz', `added ${said(added)}`);
      made.library_books.push(added.body.id);
      const badLink = await call('POST', '/v1/library/books', {
        token: s.access,
        body: { op_id: randomUUID(), title: 'كتاب', drive_url: 'https://example.com/book.pdf' },
      });
      expectStatus(badLink, 422, 'not a Google Drive file');
      const shelf = await call('GET', `/v1/profiles/${child}/library`, { token: g.access });
      const onShelf = shelf.body?.items?.find((x: { id: string }) => x.id === added.body.id);
      expect(onShelf?.fresh === true && onShelf.opened === false, `shelf ${said(shelf)}`);
      const reading = `/v1/profiles/${child}/library/${added.body.id}/reading`;
      const opened = await call('POST', reading, {
        token: g.access,
        body: { op_id: randomUUID(), page: 42 },
      });
      expect(opened.body?.opened === true && opened.body.page === 42, `opened ${said(opened)}`);
      const finished = await call('POST', reading, {
        token: g.access,
        body: { op_id: randomUUID(), finished: true },
      });
      expect(finished.body?.finished === true, `finished ${said(finished)}`);
      const list = await call('GET', '/v1/library/books', { token: s.access });
      const row = list.body?.items?.find((x: { id: string }) => x.id === added.body.id);
      expect(row?.opened_count === 1 && row.finished_count === 1, `list ${said(list)}`);
      const removed = await call('DELETE', `/v1/library/books/${added.body.id}`, {
        token: s.access,
      });
      expectStatus(removed, 204, 'removed');
      made.library_books.pop();
      const unassigned = await sync(`assignments/${REF.aPriest}`, {
        kind: 'priest',
        person_ref: REF.servant,
        deleted: true,
        updated_at: later(),
      });
      expect(unassigned.body?.state === 'removed', `role removed ${said(unassigned)}`);
      return '403, added, 422, fresh, page 42, finished, counted, removed';
    });
    await step('edit requests: the servant approves and rejects', async () => {
      const s = need(servant, 'the servant');
      const g = need(a, 'guardian A');
      const child = need(p1, 'the child');
      const ask = (changes: object) =>
        call('POST', `/v1/profiles/${child}/edit-requests`, {
          token: g.access,
          body: { op_id: randomUUID(), changes },
        });
      const first = await ask({ study_year: 5 });
      expect(first.body?.state === 'pending', `asked ${said(first)}`);
      const waiting = await call(
        'GET',
        `/v1/cohorts/${need(cohortId, 'the class')}/edit-requests`,
        { token: s.access },
      );
      expect(
        waiting.body?.items?.some((i: { id: string }) => i.id === first.body.id),
        `waiting ${said(waiting)}`,
      );
      const approved = await call('POST', `/v1/edit-requests/${first.body.id}/approve`, {
        token: s.access,
        body: { op_id: randomUUID() },
      });
      expect(
        approved.body?.state === 'approved' && approved.body.applied_in === 'church_admin',
        `approved ${said(approved)}`,
      );
      const second = await ask({ name: 'مينا عادل فهيم جرجس' });
      const rejected = await call('POST', `/v1/edit-requests/${second.body.id}/reject`, {
        token: s.access,
        body: { op_id: randomUUID(), reason: 'كلمني الأول' },
      });
      expect(rejected.body?.state === 'rejected', `rejected ${said(rejected)}`);
      return 'approved (church_admin), rejected';
    });
    await step("the servant's board: the years he follows", async () => {
      const s = need(servant, 'the servant');
      const board = await call('GET', '/v1/leaderboard?study_year=4&period=year', {
        token: s.access,
      });
      expect(
        board.body?.study_years?.includes(4) &&
          board.body.items.some((i: { person_ref?: string }) => i.person_ref === REF.p1),
        `board ${said(board)}`,
      );
      return `years ${board.body.study_years}`;
    });
    await step('the dashboard: features, a setting, integrity (each put back)', async () => {
      const s = need(servant, 'the servant');
      // The dashboard has its own users (S-106): a Firebase token never opens it.
      const viaFirebase = await call('POST', '/v1/auth/exchange', {
        body: { id_token: await ca.idToken(REF.uidServant), client_app: 'core-admin' },
      });
      expectStatus(viaFirebase, 403, 'the dashboard refuses a Firebase token');
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD)
        return 'refuses Firebase; set ADMIN_EMAIL and ADMIN_PASSWORD (a dashboard admin) for the rest';
      const signedIn = await call('POST', '/v1/admin/auth/sign-in', {
        body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      });
      expectStatus(signedIn, 200, 'the dashboard sign-in');
      admin = {
        access: signedIn.body.access_token,
        refresh: signedIn.body.refresh_token,
        account: signedIn.body.account_id,
      };
      // A system admin sees every church: this run's is the one that holds its first person.
      const churches = await call('GET', inChurch('/v1/admin/churches'), { token: admin.access });
      for (const c of (churches.body?.items ?? []) as { id: string }[]) {
        const found = await call(
          'GET',
          `/v1/admin/people?church=${c.id}&q=${encodeURIComponent('مينا عادل فهيم')}`,
          { token: admin.access },
        );
        if ((found.body?.total ?? 0) > 0) adminChurch = c.id;
      }
      need(adminChurch, "the run's church");
      const token = admin.access;
      const refused = await call('GET', inChurch('/v1/admin/features'), { token: s.access });
      expectStatus(refused, 403, 'a Church Admin session');
      const table = await call('GET', inChurch('/v1/admin/features'), { token });
      const keys = ((table.body?.features ?? []) as { key: string }[]).map((f) => f.key);
      expect(keys.includes('notebook'), `features ${said(table)}`);
      type Cell = { enabled: boolean; source: string };
      type Row = { scope: string; ref: string; name: string; features: Record<string, Cell> };
      const rows = table.body.rows as Row[];
      const put = (path: string, enabled: boolean) =>
        call('PUT', inChurch(path), { token, body: { op_id: randomUUID(), enabled } });

      // The church: switched, and put back at the end.
      const churchWas = need(
        rows.find((r) => r.scope === 'church'),
        'the church row',
      ).features.competitions!.enabled;
      restore.push(async () => {
        await put('/v1/admin/church/features/competitions', churchWas);
      });
      const c1 = await put('/v1/admin/church/features/competitions', !churchWas);
      expect(c1.body?.enabled === !churchWas, `church ${said(c1)}`);

      // A stage that already holds its own switch, so putting it back leaves it as it was.
      let stage = { ref: 'prep', key: 'competitions', was: false, own: false };
      for (const r of rows.filter((x) => x.scope === 'stage')) {
        const own = Object.entries(r.features).find(([, v]) => v.source === 'stage');
        if (own) {
          stage = { ref: r.ref, key: own[0], was: own[1].enabled, own: true };
          break;
        }
      }
      if (!stage.own) {
        stage.was =
          rows.find((r) => r.scope === 'stage' && r.ref === 'prep')?.features.competitions
            ?.enabled ?? false;
        made.left_on_server.push(
          `stage prep's own competitions switch (same value as before the run)`,
        );
      }
      const stagePath = `/v1/admin/stages/${stage.ref}/features/${stage.key}`;
      restore.push(async () => {
        await put(stagePath, stage.was);
      });
      const s1 = await put(stagePath, !stage.was);
      expect(s1.body?.enabled === !stage.was, `stage ${said(s1)}`);

      // This run's own service.
      const svc = need(
        rows.find((r) => r.scope === 'service' && r.name === SERVICE_NAME),
        'the test service in the table',
      );
      const svcWas = svc.features.competitions!.enabled;
      made.left_on_server.push(`the competitions switch of the test service ${svc.ref}`);
      const svcPath = `/v1/admin/cohorts/${svc.ref}/features/competitions`;
      restore.push(async () => {
        await put(svcPath, svcWas);
      });
      const v1 = await put(svcPath, !svcWas);
      expect(v1.body?.scope === 'service' && v1.body.enabled === !svcWas, `service ${said(v1)}`);

      // A setting.
      const key = 'min_independent_study_year';
      const setting = await call('GET', inChurch(`/v1/admin/settings/${key}`), { token });
      expect(typeof setting.body?.value === 'number', `setting ${said(setting)}`);
      const was = setting.body.value as number;
      restore.push(async () => {
        await call('PUT', inChurch(`/v1/admin/settings/${key}`), {
          token,
          body: { op_id: randomUUID(), value: was },
        });
      });
      const next = was >= 12 ? was - 1 : was + 1;
      const changed = await call('PUT', inChurch(`/v1/admin/settings/${key}`), {
        token,
        body: { op_id: randomUUID(), value: next },
      });
      expect(changed.body?.value === next, `changed ${said(changed)}`);
      const bad = await call('PUT', inChurch(`/v1/admin/settings/${key}`), {
        token,
        body: { op_id: randomUUID(), value: 'seven' },
      });
      expectStatus(bad, 422, 'a value that does not fit');
      const integrity = await call('GET', inChurch('/v1/admin/integrity'), { token });
      expect(
        integrity.body?.tables?.some((t: { table: string }) => t.table === 'profile'),
        `integrity ${said(integrity)}`,
      );
      return (
        `church, stage ${stage.ref}/${stage.key}${stage.own ? '' : ' (new switch)'}, service, ` +
        `setting ${was}→${next}, integrity`
      );
    });
    await step('the dashboard: every switch and the setting back as they were', async () => {
      if (!admin) return 'not run: no dashboard admin (ADMIN_EMAIL, ADMIN_PASSWORD)';
      const token = admin.access;
      const before = await call('GET', inChurch('/v1/admin/features'), { token });
      const settingBefore = await call(
        'GET',
        inChurch('/v1/admin/settings/min_independent_study_year'),
        {
          token,
        },
      );
      for (const undo of restore.splice(0).reverse()) await undo();
      const after = await call('GET', inChurch('/v1/admin/features'), { token });
      const setting = await call('GET', inChurch('/v1/admin/settings/min_independent_study_year'), {
        token,
      });
      expectStatus(after, 200, 'features after');
      expect(!same(before.body, after.body), 'nothing changed back');
      expect(setting.body?.value !== settingBefore.body?.value, 'the setting did not change back');
      return `put back; setting ${setting.body?.value}`;
    });
  }

  // -----------------------------------------------------------------------------------------
  // Clean up: every account and record this run made.
  async function cleanUp(): Promise<void> {
    // A's session was revoked on purpose (step 17): it signs in again, once.
    let again: Session | undefined;
    if (a) {
      await step('guardian A signs in again after the revocation', async () => {
        again = await signIn(makhdoum, `${RUN}-guardian`, 'makhdoum-app', 'guardian A');
        return 'new session';
      });
    }
    if (p1 && again) {
      await step('the data deletion asks for the first name (422)', async () => {
        const wrong = await call('DELETE', `/v1/profiles/${p1}/data`, {
          token: need(again, 'the new session').access,
          body: { op_id: randomUUID(), confirm: 'غلط' },
        });
        expectStatus(wrong, 422, 'a wrong confirmation');
        return '422';
      });
    }
    const emptyAccount = async (who: string, uid: string, had?: Session) => {
      if (!had) return;
      await step(`clean up: ${who}'s profiles and account`, async () => {
        let s = had;
        let list = await call('GET', '/v1/profiles', { token: s.access });
        if (list.status === 401) {
          s = await signIn(makhdoum, uid, 'makhdoum-app', who);
          list = await call('GET', '/v1/profiles', { token: s.access });
        }
        const removed: string[] = [];
        for (const p of (list.body?.items ?? []) as { id: string; display_name: string }[]) {
          const r = await call('DELETE', `/v1/profiles/${p.id}/data`, {
            token: s.access,
            body: { op_id: randomUUID(), confirm: firstName(p.display_name) },
          });
          expectStatus(r, 200, `delete the data of ${p.display_name}`);
          removed.push(firstName(p.display_name));
        }
        const gone = await call('DELETE', '/v1/account', {
          token: s.access,
          body: { op_id: randomUUID(), confirm: 'DELETE' },
        });
        expectStatus(gone, 200, 'delete the account');
        markDeleted(s.account);
        return `data deleted (${removed.join(', ') || 'none'}), account deleted`;
      });
    };
    await emptyAccount('guardian A', `${RUN}-guardian`, again ?? a);
    await emptyAccount('guardian B', `${RUN}-guardian2`, b);
    await emptyAccount('person D', `${RUN}-writer`, d);

    if (withIntegration && made.integration.cohorts.length > 0) {
      await step('clean up: the integration records removed (deleted: true)', async () => {
        const at = later();
        const states: string[] = [];
        for (const ref of made.integration.assignments) {
          const body =
            ref === REF.aServant
              ? { kind: 'servant', person_ref: REF.servant, cohort_ref: REF.cls }
              : ref === REF.aPriest
                ? { kind: 'priest', person_ref: REF.servant }
                : { kind: 'membership', person_ref: ref.slice(2), cohort_ref: REF.cls };
          const r = await sync(`assignments/${ref}`, { ...body, deleted: true, updated_at: at });
          states.push(`${ref}:${r.body?.state ?? r.status}`);
        }
        for (const uid of made.integration.users) {
          const person =
            uid === REF.uidEarly ? REF.later : uid === REF.uidAdmin ? REF.admin : REF.servant;
          const r = await sync(`users/${uid}`, {
            person_ref: person,
            state: 'disabled',
            updated_at: at,
          });
          states.push(`${uid}:${r.body?.state ?? r.status}`);
        }
        for (const ref of made.integration.people) {
          const r = await sync(`people/${ref}`, { name: 'محذوف', deleted: true, updated_at: at });
          states.push(`${ref}:${r.body?.state ?? r.status}`);
        }
        for (const ref of [...made.integration.cohorts].reverse()) {
          const r = await sync(`cohorts/${ref}`, {
            name: ref === REF.service ? SERVICE_NAME : CLASS_NAME,
            kind: ref === REF.service ? 'service' : 'class',
            deleted: true,
            updated_at: at,
          });
          states.push(`${ref}:${r.body?.state ?? r.status}`);
        }
        const bad = states.filter((x) => !/:(removed|archived|disabled)$/.test(x));
        expect(bad.length === 0, `not removed: ${bad.join(', ')}`);
        made.left_on_server.push(
          `archived people: ${made.integration.people.join(', ')}`,
          `archived cohorts: ${made.integration.cohorts.join(', ')}`,
          `removed assignments: ${made.integration.assignments.join(', ')}`,
          `disabled users: ${made.integration.users.join(', ')}`,
        );
        return `${states.length} records removed, archived or disabled`;
      });
    }
    for (const x of made.accounts.filter((row) => !row.deleted)) {
      made.left_on_server.push(
        `account ${x.account_id} (${x.who}, ${x.client_app}): only a makhdoum account deletes itself`,
      );
    }
    if (servantProfile) made.left_on_server.push(`the servant's profile ${servantProfile}`);
    made.left_on_server.push(
      'access_log rows, outbox events, join and link requests, sessions and devices of this run',
    );
  }
}

// ---------------------------------------------------------------------------------------------

/** Routes only a Church Admin session (a servant, the priest) or the dashboard can use fully. */
const CHURCH_ADMIN_ONLY = new Set([
  'GET /v1/library/books',
  'POST /v1/library/books',
  'DELETE /v1/library/books/{bookId}',
  'POST /v1/profiles/{profileId}/library/{bookId}/reading',
  'POST /v1/profiles/{profileId}/claim-code',
  'POST /v1/profiles/claim',
  'DELETE /v1/profiles/{profileId}/links/{accountId}',
]);

function notRunReason(op: Operation): string {
  const churchAdminOnly =
    op.tag === 'supervision' || op.tag === 'admin' || CHURCH_ADMIN_ONLY.has(op.key);
  if (churchAdminOnly && !churchAdminKeyArg) {
    return 'the full flow needs a church-admin key (a servant, the priest or the dashboard)';
  }
  if (!INTEGRATION_KEY) return 'needs INTEGRATION_KEY (people synced first)';
  return 'not reached: an earlier step failed';
}

function report(): number {
  const failed = results.filter((r) => !r.ok);
  console.log(`\nstaging:full: ${results.length - failed.length}/${results.length} steps passed`);

  const counts = { ok: 0, refusal: 0, fail: 0, none: 0 };
  console.log('\nCoverage of openapi.json:');
  const byTag = new Map<string, Operation[]>();
  for (const op of OPERATIONS) byTag.set(op.tag, [...(byTag.get(op.tag) ?? []), op]);
  for (const [tag, ops] of [...byTag.entries()].sort(([x], [y]) => x.localeCompare(y))) {
    console.log(`  ${tag}`);
    for (const op of [...ops].sort((x, y) => x.key.localeCompare(y.key))) {
      const c = coverage.get(op.key);
      let text: string;
      if (!c) {
        counts.none++;
        text = `not run: ${notRunReason(op)}`;
      } else if (c.mark === 'ok') {
        counts.ok++;
        text = 'live ok';
      } else if (c.mark === 'refusal') {
        counts.refusal++;
        text = `live, refusal only: ${notRunReason(op)}`;
      } else {
        counts.fail++;
        text = `live FAIL (${c.step})`;
      }
      console.log(`    ${op.key.padEnd(66)} ${text}`);
    }
  }
  console.log(
    `\n${OPERATIONS.length} operations: ${counts.ok} live ok, ${counts.refusal} live refusal ` +
      `only, ${counts.fail} live FAIL, ${counts.none} not run`,
  );
  if (unmatched.size > 0) console.log(`calls outside openapi.json: ${[...unmatched].join(', ')}`);

  mkdirSync(OUT_DIR, { recursive: true });
  const file = join(OUT_DIR, `full-run-${STAMP}.json`);
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        ...made,
        steps: { passed: results.length - failed.length, failed: failed.map((f) => f.step) },
        coverage: counts,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`what this run made, and what is left on the server: ${file}`);
  return failed.length === 0 && counts.fail === 0 ? 0 : 1;
}

main()
  .then(() => process.exit(report()))
  .catch((error: unknown) => {
    console.error(error);
    process.exit(report() || 1);
  });
