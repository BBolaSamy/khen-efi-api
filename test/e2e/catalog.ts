/**
 * Every endpoint the apps call, once. The end-to-end suite calls the API through it and
 * records real responses; `npm run postman` turns the same list and those responses into
 * the Postman collection. A path parameter `:name` becomes the Postman variable `{{name}}`.
 */
export interface Endpoint {
  key: string;
  folder: string;
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  /** 'api' calls the Core; 'emulator' calls the Firebase Auth Emulator (local only). */
  target: 'api' | 'emulator';
  auth: boolean;
  description: string;
  /** Request body as Postman sends it ({{variables}} allowed). */
  postmanBody?: Record<string, unknown>;
  /** Postman test script lines run after the response (store tokens and ids). */
  postmanScript?: string[];
}

const keepTokens = [
  'if (pm.response.code === 200) {',
  '  const body = pm.response.json();',
  "  pm.environment.set('access_token', body.access_token);",
  "  pm.environment.set('refresh_token', body.refresh_token);",
  '}',
];

export const FOLDERS = [
  '0. Local setup',
  '1. Health',
  '2. Auth',
  '3. Profiles',
  '4. Programs',
  '5. Notebook',
] as const;

export const ENDPOINTS = {
  emulatorSignIn: {
    key: 'emulatorSignIn',
    folder: '0. Local setup',
    name: 'Sign in on the Firebase Auth Emulator (makhdoum project)',
    method: 'POST',
    path: '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-key',
    target: 'emulator',
    auth: false,
    description:
      'Local only. Creates an anonymous user on the Auth Emulator (project demo-makhdoum) and ' +
      'stores its Firebase ID token in {{id_token}}. In the real app this token comes from ' +
      'Google or Apple sign-in through the Firebase SDK.',
    postmanBody: { returnSecureToken: true },
    postmanScript: [
      'if (pm.response.code === 200) {',
      "  pm.environment.set('id_token', pm.response.json().idToken);",
      '}',
    ],
  },
  health: {
    key: 'health',
    folder: '1. Health',
    name: 'Health',
    method: 'GET',
    path: '/health',
    target: 'api',
    auth: false,
    description: 'Service version and database state. 503 when the database is down. No token.',
  },
  exchange: {
    key: 'exchange',
    folder: '2. Auth',
    name: 'Exchange a Firebase ID token for a Core session',
    method: 'POST',
    path: '/v1/auth/exchange',
    target: 'api',
    auth: false,
    description:
      'Call once after Firebase sign-in. Returns a 15-minute access token and a single-use ' +
      'refresh token. client_app is "makhdoum-app" or "church-admin"; the token must come from ' +
      "that app's Firebase project. Church Admin users must be synced first (403 " +
      'user_not_provisioned). Rate limited: 429 rate_limited.',
    postmanBody: { id_token: '{{id_token}}', client_app: 'makhdoum-app' },
    postmanScript: keepTokens,
  },
  refresh: {
    key: 'refresh',
    folder: '2. Auth',
    name: 'Refresh the session',
    method: 'POST',
    path: '/v1/auth/refresh',
    target: 'api',
    auth: false,
    description:
      'When any call answers 401 token_expired: refresh, store BOTH new tokens, retry the call ' +
      'once. A refresh token works once; sending an old one again revokes the whole session ' +
      '(the user must sign in again).',
    postmanBody: { refresh_token: '{{refresh_token}}' },
    postmanScript: keepTokens,
  },
  listProfiles: {
    key: 'listProfiles',
    folder: '3. Profiles',
    name: 'List my profiles',
    method: 'GET',
    path: '/v1/profiles',
    target: 'api',
    auth: true,
    description:
      'The profile picker: every profile this account may open, with its stage (decides the ' +
      'skin), program and enabled features. Build the tabs from `features` and ignore unknown keys.',
    postmanScript: [
      'const items = pm.response.json().items || [];',
      'if (items.length > 0) {',
      "  pm.environment.set('profile_id', items[0].id);",
      "  if (items[0].program_id) pm.environment.set('program_id', items[0].program_id);",
      '}',
    ],
  },
  createDevProfile: {
    key: 'createDevProfile',
    folder: '3. Profiles',
    name: 'Create a test profile (not in production)',
    method: 'POST',
    path: '/v1/dev/profiles',
    target: 'api',
    auth: true,
    description:
      'Development and staging only: a profile linked to you, enrolled in its stage at once, ' +
      'so screens can be built before linking exists. Repeating the same op_id returns the same ' +
      'profile. The route does not exist in production.',
    postmanBody: {
      op_id: '{{$guid}}',
      display_name: 'مينا عادل',
      stage: 'primary',
      role: 'guardian',
      birth_date: '2015-03-14',
      gender: 'male',
    },
    postmanScript: [
      'if (pm.response.code === 201) {',
      '  const body = pm.response.json();',
      "  pm.environment.set('profile_id', body.id);",
      "  pm.environment.set('program_id', body.program_id);",
      '}',
    ],
  },
  getProgram: {
    key: 'getProgram',
    folder: '4. Programs',
    name: 'Get the program of a stage',
    method: 'GET',
    path: '/v1/programs/:program_id',
    target: 'api',
    auth: true,
    description:
      "The current version of the profile's program: items with their targets, levels, tree " +
      'stages and streak milestones. Cache it with the ETag and send If-None-Match: a 304 ' +
      'means the cached copy is current. Item labels and art live in the app, keyed by item key.',
  },
  readDay: {
    key: 'readDay',
    folder: '5. Notebook',
    name: 'Read a day',
    method: 'GET',
    path: '/v1/profiles/:profile_id/days/:today',
    target: 'api',
    auth: true,
    description:
      'Everything the notebook screen draws for one day (YYYY-MM-DD in Africa/Cairo): the items ' +
      'of the rule in force with their values, complete, editable, and the progress block. A day ' +
      'with no marks returns every item at 0. A future day is 422.',
  },
  mark: {
    key: 'mark',
    folder: '5. Notebook',
    name: 'Mark an item',
    method: 'POST',
    path: '/v1/profiles/:profile_id/days/:today/marks',
    target: 'api',
    auth: true,
    description:
      "Sets one item's value and returns the updated day, so no second read is needed. Make a " +
      'new op_id per mark and keep it with the mark in the offline queue: resending the same ' +
      'op_id changes nothing and returns the first answer. A value above the target is capped. ' +
      '422 for an item not in that day, 409 for a day that is not editable. When ' +
      'progress.streak_milestone is set, celebrate it.',
    postmanBody: { op_id: '{{$guid}}', item: 'bible', value: 2 },
  },
} satisfies Record<string, Endpoint>;

export type EndpointKey = keyof typeof ENDPOINTS;
