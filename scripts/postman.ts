// Builds the Postman collection and environments from the endpoint catalog and the
// responses recorded by the end-to-end suite. Run after `npm run test:e2e`:
//   npm run test:e2e && npm run postman
// Output: docs/api/khen-efi-api.postman_collection.json, docs/api/*.postman_environment.json
import { readFileSync, writeFileSync } from 'node:fs';
import type { Recorded } from '../test/e2e/client';
import { App, Endpoint, ENDPOINTS, FOLDERS } from '../test/e2e/catalog';

const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  304: 'Not Modified',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  503: 'Service Unavailable',
};

const VARIABLES = [
  'base_url',
  'emulator_url',
  'id_token',
  'access_token',
  'refresh_token',
  'profile_id',
  'program_id',
  'today',
  'week_start',
  'device_id',
  'inbox_item_id',
  'servant_access_token',
  'integration_key',
  'cohort_id',
  'link_request_id',
  'suggestion_id',
  'claim_code',
  'invite_token',
  'account_id',
  'person_ref',
  'cohort_ref',
  'assignment_ref',
  'uid',
  'admin_access_token',
  'admin_email',
  'admin_password',
  'admin_invite_token',
  'admin_invite_id',
  'invite_id',
  'admin_account_id',
  'church',
  'feature_key',
  'stage',
  'setting_key',
  'book_id',
  'edit_request_id',
  'study_year',
  'op_id',
];

function url(endpoint: Endpoint, path: string) {
  const host = endpoint.target === 'api' ? '{{base_url}}' : '{{emulator_url}}';
  const [pathPart = '', query] = path.split('?');
  return {
    raw: `${host}${path}`,
    host: [host],
    path: pathPart.split('/').filter(Boolean),
    ...(query && {
      query: query.split('&').map((pair) => {
        const [key, value] = pair.split('=');
        return { key, value };
      }),
    }),
  };
}

/** /v1/profiles/:profile_id -> /v1/profiles/{{profile_id}} */
function templatePath(path: string): string {
  return path.replace(/([/=]):([a-z_]+)/g, '$1{{$2}}');
}

function body(value: unknown) {
  return value === undefined
    ? undefined
    : { mode: 'raw', raw: JSON.stringify(value, null, 2), options: { raw: { language: 'json' } } };
}

function headerList(headers: Record<string, string>) {
  return Object.entries(headers).map(([key, value]) => ({ key, value }));
}

function request(endpoint: Endpoint, examples: Recorded[]) {
  const headers = [{ key: 'Accept', value: 'application/json' }];
  if (endpoint.postmanBody) headers.push({ key: 'Content-Type', value: 'application/json' });
  if (endpoint.postmanFile) headers.push({ key: 'Content-Type', value: endpoint.postmanFile });
  for (const [key, value] of Object.entries(endpoint.postmanHeaders ?? {})) {
    headers.push({ key, value });
  }
  const seen = new Set<string>();
  const responses = examples
    .filter((e) => !seen.has(e.example) && seen.add(e.example))
    .map((e) => ({
      name: e.example,
      originalRequest: {
        method: e.request.method,
        header: headerList(e.request.headers),
        url: url(endpoint, e.request.path),
        body: typeof e.request.body === 'string' ? undefined : body(e.request.body),
      },
      status: STATUS_TEXT[e.response.status] ?? String(e.response.status),
      code: e.response.status,
      _postman_previewlanguage: typeof e.response.body === 'string' ? 'text' : 'json',
      header: headerList(e.response.headers),
      body:
        e.response.body === null
          ? ''
          : typeof e.response.body === 'string'
            ? e.response.body
            : JSON.stringify(e.response.body, null, 2),
    }));

  return {
    name: endpoint.name,
    request: {
      method: endpoint.method,
      header: headers,
      url: url(endpoint, templatePath(endpoint.path)),
      body: endpoint.postmanFile ? { mode: 'file', file: { src: '' } } : body(endpoint.postmanBody),
      description: endpoint.description,
      ...(!endpoint.auth
        ? { auth: { type: 'noauth' } }
        : endpoint.bearerVariable
          ? {
              auth: {
                type: 'bearer',
                bearer: [{ key: 'token', value: `{{${endpoint.bearerVariable}}}`, type: 'string' }],
              },
            }
          : {}),
    },
    ...(endpoint.postmanScript && {
      event: [
        { listen: 'test', script: { type: 'text/javascript', exec: endpoint.postmanScript } },
      ],
    }),
    response: responses,
  };
}

const DESCRIPTION = [
  'The API of Khen Efi Core, as the makhdoum app and Church Admin call it.',
  '',
  'Start: pick the "Core local" environment, run "0. Local setup", then "2. Auth / Exchange".',
  'Tokens, profile_id and program_id are stored by the requests themselves; `today` is set to',
  'the current date in Africa/Cairo before every request. Every request has saved examples',
  'recorded from the end-to-end tests: the success case and each refusal.',
  '',
  'Guide: docs/api/README.md. Contract: openapi.json, Swagger UI at /docs (not in production).',
].join('\n');

/** Whose collection each folder goes to, unless the endpoint names its own `apps`. */
const FOLDER_APPS: Record<string, App[]> = {
  '0. Local setup': ['makhdoum-app', 'church-admin'],
  '1. Health': ['makhdoum-app', 'church-admin'],
  '2. Auth': ['makhdoum-app', 'church-admin'],
  '3. Profiles': ['makhdoum-app'],
  '4. Programs': ['makhdoum-app'],
  '5. Notebook': ['makhdoum-app'],
  '6. Progress': ['makhdoum-app'],
  '7. Notifications': ['makhdoum-app'],
  '8. Linking (makhdoum app)': ['makhdoum-app'],
  '9. Church Admin: links and invites': ['church-admin'],
  '10. Integration (Church Admin backend)': ['church-admin'],
  '11. Church Admin: follow-up': ['church-admin'],
  '12. Dashboard (core-admin)': [],
  '13. Library': ['makhdoum-app', 'church-admin'],
};

const APP_COLLECTIONS: { app: App; file: string; name: string; description: string[] }[] = [
  {
    app: 'makhdoum-app',
    file: 'docs/api/makhdoum-app.postman_collection.json',
    name: 'Khen Efi Core API: makhdoum app',
    description: [
      'Every call the makhdoum app makes, with saved examples recorded from the end-to-end tests.',
      'Guide: docs/api/makhdoum-app.md.',
    ],
  },
  {
    app: 'church-admin',
    file: 'docs/api/church-admin.postman_collection.json',
    name: 'Khen Efi Core API: Church Admin',
    description: [
      'Every call the Church Admin app and its backend make, with saved examples recorded from',
      'the end-to-end tests. Folder 10 uses the integration key, never the app.',
      'Guide: docs/api/church-admin.md.',
    ],
  },
];

function appsOf(endpoint: Endpoint): App[] {
  return endpoint.apps ?? FOLDER_APPS[endpoint.folder] ?? [];
}

function main(): void {
  const recorded = (
    JSON.parse(readFileSync('docs/api/examples.json', 'utf8')) as { examples: Recorded[] }
  ).examples;
  const endpoints = Object.values(ENDPOINTS) as Endpoint[];

  const collection = {
    info: { name: 'Khen Efi Core API', description: DESCRIPTION, schema: SCHEMA },
    auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{access_token}}', type: 'string' }] },
    event: [
      {
        listen: 'prerequest',
        script: {
          type: 'text/javascript',
          exec: [
            '// A day is a calendar date in Africa/Cairo.',
            "pm.environment.set('today', new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }));",
            "pm.environment.set('week_start', new Date(Date.now() - 6 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }));",
          ],
        },
      },
    ],
    item: FOLDERS.map((folder) => ({
      name: folder,
      item: endpoints
        .filter((e) => e.folder === folder)
        .map((e) =>
          request(
            e,
            recorded.filter((r) => r.key === e.key),
          ),
        ),
    })),
  };
  writeFileSync(
    'docs/api/khen-efi-api.postman_collection.json',
    `${JSON.stringify(collection, null, 2)}\n`,
  );

  // One collection per app, for its own developer (S-091): only the folders and requests it uses.
  for (const target of APP_COLLECTIONS) {
    const own = {
      ...collection,
      info: {
        ...collection.info,
        name: target.name,
        description: [...target.description, '', DESCRIPTION].join('\n'),
      },
      item: FOLDERS.map((folder) => ({
        name: folder,
        item: endpoints
          .filter((e) => e.folder === folder && appsOf(e).includes(target.app))
          .map((e) =>
            request(
              e,
              recorded.filter((r) => r.key === e.key),
            ),
          ),
      })).filter((f) => f.item.length > 0),
    };
    writeFileSync(target.file, `${JSON.stringify(own, null, 2)}\n`);
  }

  const environment = (name: string, values: Record<string, string>) => ({
    name,
    values: VARIABLES.map((key) => ({ key, value: values[key] ?? '', enabled: true })),
    _postman_variable_scope: 'environment',
  });
  writeFileSync(
    'docs/api/local.postman_environment.json',
    `${JSON.stringify(
      environment('Core local', {
        base_url: 'http://localhost:3000',
        emulator_url: 'http://127.0.0.1:9099',
        integration_key: 'local-only-integration-key-change-me-0123456789',
      }),
      null,
      2,
    )}\n`,
  );
  writeFileSync(
    'docs/api/staging.postman_environment.json',
    `${JSON.stringify(
      environment('Core staging', {
        // The staging VPS's sslip.io name until the domain exists (khen-efi-infra README).
        base_url: process.env.STAGING_BASE_URL ?? 'https://139-99-105-53.sslip.io',
      }),
      null,
      2,
    )}\n`,
  );

  const counts = collection.item.map((f) => `${f.name}: ${f.item.length}`).join(', ');
  console.log(`postman: ${recorded.length} examples; ${counts}`);
}

main();
