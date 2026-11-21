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
  '6. Progress',
  '7. Notifications',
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
  readRule: {
    key: 'readRule',
    folder: '5. Notebook',
    name: 'Read the rule in force',
    method: 'GET',
    path: '/v1/profiles/:profile_id/rule',
    target: 'api',
    auth: true,
    description:
      'The rule in force today for each weekday (0 = Sunday): which items apply and their ' +
      'targets. source is "program" (the stage default) or "personal" (set by a servant or the ' +
      'priest from Church Admin); show who set it and since when.',
  },
  recordSacrament: {
    key: 'recordSacrament',
    folder: '5. Notebook',
    name: 'Record a confession or communion date',
    method: 'POST',
    path: '/v1/profiles/:profile_id/sacraments',
    target: 'api',
    auth: true,
    description:
      'Dates only, never text. Communion: any day in the last 90 days; confession: today. ' +
      'Other dates 422. It does not change the day, the streak or the tree. Returns the last ' +
      'date of each kind.',
    postmanBody: { op_id: '{{$guid}}', kind: 'communion', date: '{{today}}' },
  },
  readProgress: {
    key: 'readProgress',
    folder: '6. Progress',
    name: 'Read progress',
    method: 'GET',
    path: '/v1/profiles/:profile_id/progress',
    target: 'api',
    auth: true,
    description:
      'Streak, level, part, complete days in the part, days needed and the tree: the same block ' +
      "as today's day response, for the home screen.",
  },
  listMedals: {
    key: 'listMedals',
    folder: '6. Progress',
    name: 'List medals',
    method: 'GET',
    path: '/v1/profiles/:profile_id/medals',
    target: 'api',
    auth: true,
    description:
      'Earned medals with their date, and locked ones with what earns them. Medals are judged ' +
      'a few seconds after a mark or the nightly close, never in the mark itself. Names and art ' +
      'live in the app, by key.',
  },
  setPin: {
    key: 'setPin',
    folder: '3. Profiles',
    name: 'Set or remove the PIN of a profile',
    method: 'PUT',
    path: '/v1/profiles/:profile_id/pin',
    target: 'api',
    auth: true,
    description:
      'Optional privacy for a teenager on a shared phone. pin: 4 to 6 digits, or null to ' +
      'remove it. Every other session (guardians included) must then unlock the profile. ' +
      'The list of profiles shows pin_protected.',
    postmanBody: { op_id: '{{$guid}}', pin: '2468' },
  },
  unlock: {
    key: 'unlock',
    folder: '3. Profiles',
    name: 'Unlock a PIN-protected profile',
    method: 'POST',
    path: '/v1/profiles/:profile_id/unlock',
    target: 'api',
    auth: true,
    description:
      'When a call answers 403 profile_locked, show the PIN screen and unlock: the session may ' +
      'open the profile until unlocked_until. Wrong PIN: 403 with tries_before_lock; after 3 ' +
      'wrong PINs, 429 rate_limited with retry_after_seconds (the wait doubles each time).',
    postmanBody: { pin: '2468' },
  },
  registerDevice: {
    key: 'registerDevice',
    folder: '7. Notifications',
    name: 'Register this device for push',
    method: 'POST',
    path: '/v1/devices',
    target: 'api',
    auth: true,
    description:
      'Makhdoum app only. Send the FCM token after sign-in and whenever FCM gives a new one. ' +
      'Keep the returned id: DELETE it on sign-out. A push carries data.profile_id: open the ' +
      'app on that profile.',
    postmanBody: {
      op_id: '{{$guid}}',
      push_token: 'fcm-token-from-the-firebase-sdk',
      platform: 'android',
    },
    postmanScript: [
      'if (pm.response.code === 200) {',
      "  pm.environment.set('device_id', pm.response.json().id);",
      '}',
    ],
  },
  removeDevice: {
    key: 'removeDevice',
    folder: '7. Notifications',
    name: 'Remove this device (sign-out)',
    method: 'DELETE',
    path: '/v1/devices/:device_id',
    target: 'api',
    auth: true,
    description: 'On sign-out: this install stops receiving pushes. 204, no body.',
  },
  readInbox: {
    key: 'readInbox',
    folder: '7. Notifications',
    name: 'Read the inbox',
    method: 'GET',
    path: '/v1/profiles/:profile_id/inbox',
    target: 'api',
    auth: true,
    description:
      'Every notification of the profile, newest first, including those whose push never ' +
      'arrived. ?limit=50&cursor=<next_cursor> for older ones.',
    postmanScript: [
      'const items = pm.response.json().items || [];',
      "if (items.length > 0) pm.environment.set('inbox_item_id', items[0].id);",
    ],
  },
  markRead: {
    key: 'markRead',
    folder: '7. Notifications',
    name: 'Mark a notification read',
    method: 'POST',
    path: '/v1/profiles/:profile_id/inbox/:inbox_item_id/read',
    target: 'api',
    auth: true,
    description:
      'Sets read_at. Doing it again changes nothing. Needs an item from "Read the inbox": a new ' +
      "profile's inbox stays empty until its first notification (404 until then).",
    postmanBody: { op_id: '{{$guid}}' },
  },
  readPrefs: {
    key: 'readPrefs',
    folder: '7. Notifications',
    name: 'Read notification preferences',
    method: 'GET',
    path: '/v1/profiles/:profile_id/notification-prefs',
    target: 'api',
    auth: true,
    description:
      'Each kind on or off; timed kinds (tree_reminder, the Sunday reminders) with their Cairo ' +
      'hour. Unset kinds are on at their default time.',
  },
  setPrefs: {
    key: 'setPrefs',
    folder: '7. Notifications',
    name: 'Change notification preferences',
    method: 'PUT',
    path: '/v1/profiles/:profile_id/notification-prefs',
    target: 'api',
    auth: true,
    description:
      'Send only the kinds to change. time is on the hour (HH:00, Cairo). A kind that is off ' +
      'writes neither an inbox item nor a push.',
    postmanBody: {
      op_id: '{{$guid}}',
      items: [{ kind: 'tree_reminder', enabled: true, time: '21:00' }],
    },
  },
} satisfies Record<string, Endpoint>;

export type EndpointKey = keyof typeof ENDPOINTS;
