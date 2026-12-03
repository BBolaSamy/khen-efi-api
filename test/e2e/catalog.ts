/**
 * Every endpoint the apps call, once. The end-to-end suite calls the API through it and
 * records real responses; `npm run postman` turns the same list and those responses into
 * the Postman collection. A path parameter `:name` becomes the Postman variable `{{name}}`.
 */
/** The two client apps that get a hand-off of their own (S-091). */
export type App = 'makhdoum-app' | 'church-admin';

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
  /** Extra headers Postman sends (the integration server key). */
  postmanHeaders?: Record<string, string>;
  /**
   * The apps whose developers get this request in their own collection; absent: by its folder
   * (scripts/postman.ts, FOLDER_APPS). An empty list: the combined collection only.
   */
  apps?: App[];
  /** The body is a file of this type (the photo), chosen in Postman. */
  postmanFile?: string;
  /** The Postman variable holding the bearer token, when not {{access_token}}. */
  bearerVariable?: string;
}

const servant = 'servant_access_token';
const admin = 'admin_access_token';
const serverKey = { 'X-Integration-Key': '{{integration_key}}' };

const keepAdminTokens = [
  'if (pm.response.code === 200) {',
  '  const body = pm.response.json();',
  "  pm.environment.set('admin_access_token', body.access_token);",
  "  pm.environment.set('refresh_token', body.refresh_token);",
  '}',
];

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
  '8. Linking (makhdoum app)',
  '9. Church Admin: links and invites',
  '10. Integration (Church Admin backend)',
  '11. Church Admin: follow-up',
  '12. Dashboard (core-admin)',
  '13. Library',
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
  readDays: {
    key: 'readDays',
    folder: '5. Notebook',
    name: 'Days of a range (week strip, day map)',
    method: 'GET',
    path: '/v1/profiles/:profile_id/days?from=:week_start&to=:today',
    target: 'api',
    auth: true,
    description:
      'Every day from `from` to `to` (both included, at most 93): complete (the tree drank), ' +
      'marked (at least one item) or neither. No items: open a day with Read a day.',
  },
  about: {
    key: 'about',
    folder: '3. Profiles',
    name: 'About a profile (account screen)',
    method: 'GET',
    path: '/v1/profiles/:profile_id/about',
    target: 'api',
    auth: true,
    description:
      "The profile's facts for the account screen («بياناتي»): gender (for the app's wording), " +
      'school year and the next one with its Nayrouz date, the church, its classes and their ' +
      'servants by name.',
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
      "as today's day response, for the home screen. The tree: stage 1-30 with its shape, " +
      'thirst level 1-15, state and hours since it started, and when it dies; draw it, never ' +
      'calculate it.',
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
      'Each kind on or off; timed kinds (tree_reminder, the Sunday reminders, fast_reminder at ' +
      '07:00) with their Cairo hour. Unset kinds are on at their default time.',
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
  readItemReminders: {
    key: 'readItemReminders',
    folder: '7. Notifications',
    name: 'Read item reminders',
    method: 'GET',
    path: '/v1/profiles/:profile_id/item-reminders',
    target: 'api',
    auth: true,
    description:
      "Every item of the profile's stage with its push reminder: on or off, its time (HH:00, " +
      "Cairo) and the stage's default_time. Every reminder is a push from the server, sent " +
      'only for items still unfinished at that hour. The app schedules nothing on the device.',
  },
  setItemReminders: {
    key: 'setItemReminders',
    folder: '7. Notifications',
    name: 'Change item reminders',
    method: 'PUT',
    path: '/v1/profiles/:profile_id/item-reminders',
    target: 'api',
    auth: true,
    description:
      'Send only the items to change. time is on the hour; null goes back to the stage time; ' +
      'an absent time keeps the current one. The kind item_reminder in notification-prefs ' +
      'turns them all off at once.',
    postmanBody: {
      op_id: '{{$guid}}',
      items: [{ key: 'bible', enabled: true, time: '07:00' }],
    },
  },
  integrationCohort: {
    key: 'integrationCohort',
    folder: '10. Integration (Church Admin backend)',
    name: 'Sync a service, class or group',
    method: 'PUT',
    path: '/v1/integration/cohorts/:cohort_ref',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description:
      "Church Admin's backend only, with the server key in X-Integration-Key (never a user " +
      'session). The full record each time with its updated_at: a repeat or an older record ' +
      'changes nothing (applied: false). A deleted cohort is archived.',
    postmanBody: {
      name: 'فصل رابعة ابتدائي',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 4,
      updated_at: '2026-11-21T09:00:00Z',
    },
  },
  integrationPerson: {
    key: 'integrationPerson',
    folder: '10. Integration (Church Admin backend)',
    name: 'Sync a person',
    method: 'PUT',
    path: '/v1/integration/people/:person_ref',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description:
      'Creates or updates the profile of this person_ref. Phones are kept as HMAC only and the ' +
      'address is dropped. deleted: true archives the profile and keeps its data. Users and ' +
      'assignments that waited for this person are applied in the same call.',
    postmanBody: {
      name: 'مينا عادل فهيم',
      gender: 'male',
      birth_date: '2015-03-14',
      study_year: 4,
      family_ref: 'fam-1',
      phones: { self: [], father: ['01012345678'], mother: [] },
      updated_at: '2026-11-21T09:00:00Z',
    },
  },
  integrationAssignment: {
    key: 'integrationAssignment',
    folder: '10. Integration (Church Admin backend)',
    name: 'Sync a membership, a servant assignment or the priest role',
    method: 'PUT',
    path: '/v1/integration/assignments/:assignment_ref',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description:
      'kind membership puts a makhdoum in a cohort and on its stage; kind servant lets him ' +
      'follow the cohort within scope (gender, study_year) with permissions view, set_rule, ' +
      'follow_servants; kind priest follows the whole church. deleted: true removes it at ' +
      'once. One that points to a person or cohort not yet synced answers 202 and applies later.',
    postmanBody: {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      scope: { gender: null, study_year: null },
      permissions: ['view', 'set_rule'],
      updated_at: '2026-11-21T09:00:00Z',
    },
  },
  integrationUser: {
    key: 'integrationUser',
    folder: '10. Integration (Church Admin backend)',
    name: 'Sync a Church Admin user',
    method: 'PUT',
    path: '/v1/integration/users/:uid',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description:
      'The Firebase uid of an approved user, with the person he is: his account can then sign ' +
      'in to the Core (POST /v1/auth/exchange with client_app church-admin) and opens his own ' +
      'profile on the "servant" program. Any other state disables the account and ends its ' +
      'sessions. The email is not kept. A user whose person has not arrived answers 202.',
    postmanBody: {
      person_ref: '900',
      email: 'servant@example.test',
      state: 'approved',
      updated_at: '2026-11-21T09:00:00Z',
    },
  },
  join: {
    key: 'join',
    folder: '8. Linking (makhdoum app)',
    name: 'Link a child by his data (join)',
    method: 'POST',
    path: '/v1/profiles/join',
    target: 'api',
    auth: true,
    description:
      "The guardian types the child's three or four names (Arabic), birth date and one phone " +
      "(the child's, the father's or the mother's). outcome linked: start now (the servant " +
      'confirms later); pending: waiting for your servant; not_found: talk to your servant; ' +
      'which_one: twins, send again with choice (one of choices) and a new op_id. With a ' +
      'class invite, send its token as invite. The answer never shows a name except the twin ' +
      'choices. Five attempts per account per day. A profile the person writes themselves ' +
      '(the join form of the app): send invite with gender, study_year (1-18) and optionally ' +
      'father_phone and mother_phone. It opens at once (outcome linked): the class link is the ' +
      "servant's approval. It continues the person Church Admin holds on a safe strong match, " +
      "otherwise it is a new profile on its school year's stage, in the class.",
    postmanBody: {
      op_id: '{{$guid}}',
      name: 'مينا عادل فهيم',
      birth_date: '2015-03-14',
      phone: '01012345678',
    },
    postmanScript: [
      'const body = pm.response.json();',
      "if (body.profile_id) pm.environment.set('profile_id', body.profile_id);",
      "if (body.request_id) pm.environment.set('link_request_id', body.request_id);",
    ],
  },
  suggestions: {
    key: 'suggestions',
    folder: '8. Linking (makhdoum app)',
    name: '"Is this also your child?" suggestions',
    method: 'GET',
    path: '/v1/profiles/suggestions',
    target: 'api',
    auth: true,
    description:
      'After a link: unlinked siblings from the same family in Church Admin, by first name only. ' +
      'Only the profiles the account opens as a guardian bring suggestions: a self link brings none.',
    postmanScript: [
      'const items = pm.response.json().items || [];',
      "if (items.length > 0) pm.environment.set('suggestion_id', items[0].id);",
    ],
  },
  acceptSuggestion: {
    key: 'acceptSuggestion',
    folder: '8. Linking (makhdoum app)',
    name: 'Accept a sibling suggestion',
    method: 'POST',
    path: '/v1/profiles/suggestions/:suggestion_id/accept',
    target: 'api',
    auth: true,
    description:
      'Same answer as a join: linked at once if he has no data yet (the servant confirms), ' +
      'otherwise pending.',
    postmanBody: { op_id: '{{$guid}}' },
  },
  claim: {
    key: 'claim',
    folder: '8. Linking (makhdoum app)',
    name: 'Open a servant profile with a code ("I have a code")',
    method: 'POST',
    path: '/v1/profiles/claim',
    target: 'api',
    auth: true,
    description:
      'The code shown in Church Admin (10 minutes, single use; dash and case do not matter) ' +
      'links this makhdoum-app account to the servant profile as self. A wrong, used or ' +
      'expired code is 422; wrong codes are rate limited.',
    postmanBody: { op_id: '{{$guid}}', code: '{{claim_code}}' },
  },
  removeLink: {
    key: 'removeLink',
    folder: '8. Linking (makhdoum app)',
    name: 'Remove my link to a profile',
    method: 'DELETE',
    path: '/v1/profiles/:profile_id/links/:account_id',
    target: 'api',
    auth: true,
    description:
      'A guardian leaves a profile: only his own link (account_id is his own), never the last ' +
      'link of the profile (409).',
  },
  myJoinRequests: {
    key: 'myJoinRequests',
    folder: '8. Linking (makhdoum app)',
    name: 'My join requests',
    method: 'GET',
    path: '/v1/profiles/join-requests',
    target: 'api',
    auth: true,
    description:
      "The account's own requests, newest first: pending (waits for the servant), approved " +
      '(open profile_id, also in GET /v1/profiles) or rejected (talk to your servant). A ' +
      'profile written from the class link is approved at once.',
  },
  linkRequests: {
    key: 'linkRequests',
    folder: '9. Church Admin: links and invites',
    name: 'Link requests of a cohort',
    method: 'GET',
    path: '/v1/cohorts/:cohort_id/link-requests',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Church Admin session of a servant assigned to the cohort (or the priest); others get ' +
      '403. Provisional links and pending requests: what the guardian typed next to what ' +
      'Church Admin holds (phone_matches says whose number it was), with the tier. held lists ' +
      'only the people the caller follows; the priest sees every candidate. cohort_id ' +
      "is the Core's id of the cohort.",
    postmanScript: [
      'const items = pm.response.json().items || [];',
      "if (items.length > 0) pm.environment.set('link_request_id', items[0].id);",
    ],
  },
  approveLink: {
    key: 'approveLink',
    folder: '9. Church Admin: links and invites',
    name: 'Approve a link request',
    method: 'POST',
    path: '/v1/link-requests/:link_request_id/approve',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Confirms a provisional link, or links a pending request. When it proposes several ' +
      'people, send person_ref to choose (some may be outside your classes and not in held).',
    postmanBody: { op_id: '{{$guid}}' },
  },
  rejectLink: {
    key: 'rejectLink',
    folder: '9. Church Admin: links and invites',
    name: 'Reject a link request',
    method: 'POST',
    path: '/v1/link-requests/:link_request_id/reject',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'A provisional link is removed and the marks made during it are deleted; a pending ' +
      'request is closed.',
    postmanBody: { op_id: '{{$guid}}' },
  },
  approveAll: {
    key: 'approveAll',
    folder: '9. Church Admin: links and invites',
    name: 'Approve every high-tier link of a cohort',
    method: 'POST',
    path: '/v1/cohorts/:cohort_id/link-requests/approve-all',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description: 'Confirms every provisional high-tier link of the cohort; returns how many.',
    postmanBody: { op_id: '{{$guid}}' },
  },
  invite: {
    key: 'invite',
    folder: '9. Church Admin: links and invites',
    name: 'Class invite link',
    method: 'POST',
    path: '/v1/cohorts/:cohort_id/invite',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'A signed token (30 days) to share as a link or QR code. A join that carries it is ' +
      'matched inside the class only, and a matching name raises the tier one step.',
    postmanBody: { op_id: '{{$guid}}' },
    postmanScript: [
      "if (pm.response.code === 200) pm.environment.set('invite_token', pm.response.json().token);",
    ],
  },
  claimCode: {
    key: 'claimCode',
    folder: '9. Church Admin: links and invites',
    name: 'Code to open my servant profile in the makhdoum app',
    method: 'POST',
    path: '/v1/profiles/:profile_id/claim-code',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Church Admin session, own profile only. Show the code; it works once, for 10 minutes.',
    postmanBody: { op_id: '{{$guid}}' },
    postmanScript: [
      "if (pm.response.code === 200) pm.environment.set('claim_code', pm.response.json().code);",
    ],
  },
  followers: {
    key: 'followers',
    folder: '3. Profiles',
    name: 'Who follows me',
    method: 'GET',
    path: '/v1/profiles/:profile_id/followers',
    target: 'api',
    auth: true,
    description:
      'Everyone who holds a permission on this profile (priest, class servant, service leader), ' +
      'with view or set_rule, and the last time each one looked at it.',
  },
  listCohorts: {
    key: 'listCohorts',
    folder: '11. Church Admin: follow-up',
    name: 'Cohorts I may follow',
    method: 'GET',
    path: '/v1/cohorts',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      "The cohorts of the servant's assignments (all of them for the priest). A holder of " +
      'follow_servants and the priest also get kind servants: the servants of a service. Show ' +
      'the Notebook button only for people of these cohorts.',
    postmanScript: [
      'const items = pm.response.json().items || [];',
      "if (items.length > 0) pm.environment.set('cohort_id', items[0].id);",
    ],
  },
  cohortSummary: {
    key: 'cohortSummary',
    folder: '11. Church Admin: follow-up',
    name: 'Class follow-up',
    method: 'GET',
    path: '/v1/cohorts/:cohort_id/summary',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      "Each member within the assignment's scope: linked, marked today, complete days of the " +
      'last 7, streak, level, needs_encouragement. Names come from Church Admin; join on ' +
      'person_ref. Every member shown is written to the access log.',
  },
  personSummary: {
    key: 'personSummary',
    folder: '11. Church Admin: follow-up',
    name: "A makhdoum's notebook summary",
    method: 'GET',
    path: '/v1/people/:person_ref/summary',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Progress only. 404 person_not_synced: "still being prepared". linked false: "has not ' +
      'activated the app yet" (the rest is null). Outside the assignment: 403.',
  },
  personDay: {
    key: 'personDay',
    folder: '11. Church Admin: follow-up',
    name: "A makhdoum's day (read-only)",
    method: 'GET',
    path: '/v1/people/:person_ref/days/:today',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description: 'The day shape, always editable: false. A servant never marks for anyone.',
  },
  personDays: {
    key: 'personDays',
    folder: '11. Church Admin: follow-up',
    name: "A makhdoum's days of a range",
    method: 'GET',
    path: '/v1/people/:person_ref/days?from=:week_start&to=:today',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description: 'Complete, marked or neither for each day («آخر ٧ أيام»). Logged in access_log.',
  },
  personMedals: {
    key: 'personMedals',
    folder: '11. Church Admin: follow-up',
    name: "A makhdoum's medals",
    method: 'GET',
    path: '/v1/people/:person_ref/medals',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Earned with their date, locked with what earns them and how far he is. Logged in ' +
      'access_log.',
  },
  personRule: {
    key: 'personRule',
    folder: '11. Church Admin: follow-up',
    name: "Read a makhdoum's rule",
    method: 'GET',
    path: '/v1/people/:person_ref/rule',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'The rule in force, who set it (by name) and since when, and offered_items: the only ' +
      "items of the person's stage a rule may hold.",
  },
  setPersonRule: {
    key: 'setPersonRule',
    folder: '11. Church Admin: follow-up',
    name: "Set a makhdoum's rule",
    method: 'PUT',
    path: '/v1/people/:person_ref/rule',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Needs set_rule on that person. All seven weekdays (0 = Sunday), items of the stage only, ' +
      'from today or later (past days keep their rule). The owner is notified.',
    postmanBody: {
      op_id: '{{$guid}}',
      effective_date: '{{today}}',
      weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        items: [{ key: 'bible', target: 3 }],
      })),
    },
  },
  setPersonLevel: {
    key: 'setPersonLevel',
    folder: '11. Church Admin: follow-up',
    name: "Change a makhdoum's level",
    method: 'PUT',
    path: '/v1/people/:person_ref/level',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Needs set_rule. The new part counts from tomorrow, from zero complete days. The owner ' +
      'is notified.',
    postmanBody: { op_id: '{{$guid}}', level: 2, part: 1 },
  },
  encourage: {
    key: 'encourage',
    folder: '11. Church Admin: follow-up',
    name: 'Encourage members of a cohort',
    method: 'POST',
    path: '/v1/cohorts/:cohort_id/encourage',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'person_refs, or all_needing: true. text (up to 200 characters) or the stage template. ' +
      "Signed with the servant's name; unlinked people are skipped and reported. Five a day.",
    postmanBody: { op_id: '{{$guid}}', all_needing: true, template: 'encouragement' },
  },
  integrationSacraments: {
    key: 'integrationSacraments',
    folder: '10. Integration (Church Admin backend)',
    name: 'Sync confession and communion dates',
    method: 'PUT',
    path: '/v1/integration/people/:person_ref/sacraments',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description:
      'Dates recorded in Church Admin; dates already held are ignored. They are never sent back.',
    postmanBody: { sacraments: [{ kind: 'confession', date: '2026-11-20' }] },
  },
  reconcile: {
    key: 'reconcile',
    folder: '10. Integration (Church Admin backend)',
    name: 'Nightly reconciliation (one page)',
    method: 'POST',
    path: '/v1/integration/reconcile',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description:
      'Per kind, every ref with its updated_at, in pages under one run_id. Answers missing and ' +
      'stale (send them again) and, on the last page, extra. after_resend: true for the check ' +
      'after resending; a difference then raises an alert.',
    postmanBody: {
      run_id: '{{$guid}}',
      kind: 'person',
      items: [{ ref: '5512', updated_at: '2026-11-21T09:00:00Z' }],
      last_page: true,
    },
  },
  integrationCounts: {
    key: 'integrationCounts',
    folder: '10. Integration (Church Admin backend)',
    name: 'Counts, to compare with Church Admin',
    method: 'GET',
    path: '/v1/integration/counts',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description: 'How many people, users, cohorts and assignments the Core holds.',
  },
  ping: {
    key: 'ping',
    folder: '10. Integration (Church Admin backend)',
    name: "Ping Church Admin's coreEvents function",
    method: 'POST',
    path: '/v1/admin/integration/ping',
    target: 'api',
    auth: false,
    postmanHeaders: serverKey,
    description:
      'Sends a signed ping now and reports what happened. skipped: no CHURCH_ADMIN_EVENTS_URL ' +
      'on this server.',
  },
  deleteData: {
    key: 'deleteData',
    folder: '3. Profiles',
    name: "Delete a profile's data",
    method: 'DELETE',
    path: '/v1/profiles/:profile_id/data',
    target: 'api',
    auth: true,
    description:
      'For good: days, marks, rule versions, progress, medals, sacrament dates, inbox and every ' +
      "account's link. confirm is the profile's first name, typed by the user. The person stays " +
      "in Church Admin's records, empty; the access log stays. A follower cannot.",
    postmanBody: { op_id: '{{$guid}}', confirm: 'مينا' },
  },
  adminAcceptInvite: {
    key: 'adminAcceptInvite',
    folder: '12. Dashboard (core-admin)',
    name: 'Accept an invite: choose a password',
    method: 'POST',
    path: '/v1/admin/auth/accept-invite',
    target: 'api',
    auth: false,
    description:
      'The dashboard has its own users (S-106): a system admin with an email and a password on ' +
      'the server, apart from Church Admin and Firebase. The token comes from an invite link ' +
      "(an owner's, or the server command for the first owner). Works once; 7 days (24 hours " +
      'from the server command). A password is 8 to 200 characters. Opens a core-admin session.',
    postmanBody: { token: '{{admin_invite_token}}', password: '{{admin_password}}' },
    postmanScript: keepAdminTokens,
  },
  adminSignIn: {
    key: 'adminSignIn',
    folder: '12. Dashboard (core-admin)',
    name: 'Sign in with email and password',
    method: 'POST',
    path: '/v1/admin/auth/sign-in',
    target: 'api',
    auth: false,
    description:
      'A wrong password and an unknown email get the same 401. Five wrong passwords in a row ' +
      'lock the email (429 with retry_after_seconds: a minute, doubling, at most an hour). The ' +
      'session renews at POST /v1/auth/refresh and ends at POST /v1/auth/sign-out, like any.',
    postmanBody: { email: '{{admin_email}}', password: '{{admin_password}}' },
    postmanScript: keepAdminTokens,
  },
  adminMe: {
    key: 'adminMe',
    folder: '12. Dashboard (core-admin)',
    name: 'The signed-in system admin',
    method: 'GET',
    path: '/v1/admin/me',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'Email and role (owner or admin). 403 for anyone who is not a system admin.',
  },
  adminChangePassword: {
    key: 'adminChangePassword',
    folder: '12. Dashboard (core-admin)',
    name: 'Change my password',
    method: 'PUT',
    path: '/v1/admin/me/password',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'Every session of the account ends; the answer is the new session.',
    postmanBody: {
      op_id: '{{$guid}}',
      current_password: '{{admin_password}}',
      new_password: 'a-new-password',
    },
    postmanScript: keepAdminTokens,
  },
  adminChurches: {
    key: 'adminChurches',
    folder: '12. Dashboard (core-admin)',
    name: 'Every church on the server',
    method: 'GET',
    path: '/v1/admin/churches',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      'A system admin sees every church. The routes about one church take ?church=<id>; ' +
      'without it, the only church on the server, or 422 when there are several.',
  },
  adminList: {
    key: 'adminList',
    folder: '12. Dashboard (core-admin)',
    name: 'The admins and the pending invites',
    method: 'GET',
    path: '/v1/admin/admins',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'Never a password or a token. The pending invites are for an owner only.',
  },
  adminInvite: {
    key: 'adminInvite',
    folder: '12. Dashboard (core-admin)',
    name: 'Invite an admin (owner only)',
    method: 'POST',
    path: '/v1/admin/invites',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      'The token is in this answer only: the dashboard makes the link /#/accept?token=… to ' +
      'send. 7 days, works once; a new invite to the same email ends the pending one. To an ' +
      'existing admin it lets him set a new password. role: admin (default) or owner.',
    postmanBody: { op_id: '{{$guid}}', email: 'helper@example.org' },
  },
  adminRevokeInvite: {
    key: 'adminRevokeInvite',
    folder: '12. Dashboard (core-admin)',
    name: 'Take an invite back (owner only)',
    method: 'DELETE',
    path: '/v1/admin/invites/:invite_id',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: '204; 404 when it was used, taken back or never made.',
  },
  adminSetState: {
    key: 'adminSetState',
    folder: '12. Dashboard (core-admin)',
    name: 'Disable or enable an admin (owner only)',
    method: 'PUT',
    path: '/v1/admin/admins/:account_id/state',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'Disabling ends his sessions at once. Never your own account (422).',
    postmanBody: { op_id: '{{$guid}}', state: 'disabled' },
  },
  adminFeatures: {
    key: 'adminFeatures',
    folder: '12. Dashboard (core-admin)',
    name: 'Features table: church, stages and services',
    method: 'GET',
    path: '/v1/admin/features?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      'A system admin of the dashboard (S-106); church is optional when the server has one. ' +
      'Each row (the ' +
      'church, each stage, each service) against each feature: enabled, and the level that ' +
      'decided it (service beats stage beats church).',
  },
  setServiceFeature: {
    key: 'setServiceFeature',
    folder: '12. Dashboard (core-admin)',
    name: 'Switch a feature for a service',
    method: 'PUT',
    path: '/v1/admin/cohorts/:cohort_id/features/:feature_key?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'Logged with who and when; emits feature.changed. Turning off deletes nothing.',
    postmanBody: { op_id: '{{$guid}}', enabled: true },
  },
  setStageFeature: {
    key: 'setStageFeature',
    folder: '12. Dashboard (core-admin)',
    name: 'Switch a feature for a stage',
    method: 'PUT',
    path: '/v1/admin/stages/:stage/features/:feature_key?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'A stage: primary, prep, secondary, university or servant.',
    postmanBody: { op_id: '{{$guid}}', enabled: true },
  },
  setChurchFeature: {
    key: 'setChurchFeature',
    folder: '12. Dashboard (core-admin)',
    name: 'Switch a feature for the whole church',
    method: 'PUT',
    path: '/v1/admin/church/features/:feature_key?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'The default every stage and service inherits.',
    postmanBody: { op_id: '{{$guid}}', enabled: false },
  },
  getSetting: {
    key: 'getSetting',
    folder: '12. Dashboard (core-admin)',
    name: 'Read a church setting',
    method: 'GET',
    path: '/v1/admin/settings/:setting_key?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      'min_independent_study_year: from this study year a child may have his own account (default 6).',
  },
  setSetting: {
    key: 'setSetting',
    folder: '12. Dashboard (core-admin)',
    name: 'Change a church setting',
    method: 'PUT',
    path: '/v1/admin/settings/:setting_key?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description: 'Typed per key; a value that does not fit is 422.',
    postmanBody: { op_id: '{{$guid}}', value: 7 },
  },
  integrity: {
    key: 'integrity',
    folder: '12. Dashboard (core-admin)',
    name: 'Integrity report (restore drill)',
    method: 'GET',
    path: '/v1/admin/integrity?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      "Row counts per table for the admin's church, the last migration and the latest marked day: compare before and after a restore (docs/restore.md).",
  },
  adminStats: {
    key: 'adminStats',
    folder: '12. Dashboard (core-admin)',
    name: "The church's numbers per day",
    method: 'GET',
    path: '/v1/admin/stats?from=:from&to=:to&church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      'Counts only, never a person: accounts, profiles and linked profiles; profiles that ' +
      'marked their notebook today, in 7 and in 30 days; accounts that signed in in the same ' +
      'windows; profiles per stage; and per Cairo day: sign-ins, new accounts and profiles, ' +
      'marks, complete days, joins, link requests and medals. Query from and to (YYYY-MM-DD, ' +
      'both included); default the last 30 days, at most 366.',
  },
  adminPeople: {
    key: 'adminPeople',
    folder: '12. Dashboard (core-admin)',
    name: "The church's people",
    method: 'GET',
    path: '/v1/admin/people?limit=:limit&church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      'By name, 50 a page (limit up to 100, next_cursor for the next page): the name Church ' +
      'Admin holds, the stage, the classes, linked or not and by how many accounts, and the ' +
      'last day the person marked. Never a birth date, a number or the notebook. Filters: q ' +
      '(part of the name), stage, linked=yes|no. Every person shown is written to access_log.',
  },
  adminTraffic: {
    key: 'adminTraffic',
    folder: '12. Dashboard (core-admin)',
    name: "The API's traffic per day",
    method: 'GET',
    path: '/v1/admin/traffic?from=:from&to=:to',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      "The server's counts, no IP and no user: requests per Cairo day with client errors " +
      '(4xx), server errors (5xx) and the average time; per client app; and per route ' +
      'template, busiest first (at most 50). Kept 400 days; the last minute may not be in it ' +
      'yet. Query from and to as for the numbers.',
  },
  adminPing: {
    key: 'adminPing',
    folder: '12. Dashboard (core-admin)',
    name: "Ping Church Admin's coreEvents function (admin session)",
    method: 'POST',
    path: '/v1/admin/church-admin/ping?church=:church',
    target: 'api',
    auth: true,
    bearerVariable: admin,
    description:
      "The dashboard's check of the channel to Church Admin: a signed ping to the admin's church " +
      'now, and what happened (delivered, failed, or skipped when no CHURCH_ADMIN_EVENTS_URL is ' +
      "set). A failure on Church Admin's side is still 200.",
  },
  libraryAdd: {
    key: 'libraryAdd',
    apps: ['church-admin'],
    folder: '13. Library',
    name: 'The priest adds a book (a Google Drive link)',
    method: 'POST',
    path: '/v1/library/books',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'Church Admin, the priest only. The Core keeps the link and the details, never the file. ' +
      'stages empty: the whole church. notify: push to its readers, with notify_text as the ' +
      'priest writes it (absent: «في كتاب جديد في المكتبة»).',
    postmanBody: {
      op_id: '{{$guid}}',
      title: 'بستان الرهبان',
      author: 'آباء البرية',
      category: 'سير القديسين',
      pages: 240,
      note: 'اقرأوا فصل كل يوم',
      drive_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
      stages: [],
      notify: true,
      notify_text: 'كتاب جميل للصوم، اقروه سوا',
    },
    postmanScript: [
      "if (pm.response.code === 200) pm.environment.set('book_id', pm.response.json().id);",
    ],
  },
  libraryList: {
    key: 'libraryList',
    apps: ['church-admin'],
    folder: '13. Library',
    name: "The church's books, with how many opened and finished each",
    method: 'GET',
    path: '/v1/library/books',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description: 'Any servant or the priest. Counts only, never who read what.',
  },
  libraryRemove: {
    key: 'libraryRemove',
    apps: ['church-admin'],
    folder: '13. Library',
    name: 'The priest removes a book',
    method: 'DELETE',
    path: '/v1/library/books/:book_id',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description: 'It leaves every shelf. Removing it again: 204, nothing changes.',
  },
  shelf: {
    key: 'shelf',
    apps: ['makhdoum-app'],
    folder: '13. Library',
    name: "The profile's library",
    method: 'GET',
    path: '/v1/profiles/:profile_id/library',
    target: 'api',
    auth: true,
    description:
      "The books for the profile's stage, newest first, with «جديد» and its own reading " +
      '(opened, page, finished). 403 feature_disabled when the church turned the library off.',
  },
  readBook: {
    key: 'readBook',
    apps: ['makhdoum-app'],
    folder: '13. Library',
    name: 'Opened, reached a page, or finished a book',
    method: 'POST',
    path: '/v1/profiles/:profile_id/library/:book_id/reading',
    target: 'api',
    auth: true,
    description: 'The first call opens it. page and finished change only when sent.',
    postmanBody: { op_id: '{{$guid}}', page: 42 },
  },
  askEdit: {
    key: 'askEdit',
    folder: '3. Profiles',
    name: 'Ask the servant to change the profile’s data',
    method: 'POST',
    path: '/v1/profiles/:profile_id/edit-requests',
    target: 'api',
    auth: true,
    description:
      '«اطلب تعديل بياناتك». Only the fields that differ are kept (422 when none). One waiting ' +
      'request per profile (409). The class servant is told in Church Admin.',
    postmanBody: {
      op_id: '{{$guid}}',
      changes: { study_year: 5, father_phone: '01112345678' },
      note: 'نجحت وطلعت خامسة',
    },
    postmanScript: [
      "if (pm.response.code === 200) pm.environment.set('edit_request_id', pm.response.json().id);",
    ],
  },
  myEdits: {
    key: 'myEdits',
    folder: '3. Profiles',
    name: 'The profile’s edit requests and their state',
    method: 'GET',
    path: '/v1/profiles/:profile_id/edit-requests',
    target: 'api',
    auth: true,
    description:
      'Newest first. approved with applied_in church_admin: Church Admin changes it, and the ' +
      'next sync shows it; core: changed already.',
  },
  withdrawEdit: {
    key: 'withdrawEdit',
    folder: '3. Profiles',
    name: 'Withdraw a waiting edit request',
    method: 'POST',
    path: '/v1/profiles/:profile_id/edit-requests/:edit_request_id/withdraw',
    target: 'api',
    auth: true,
    description: 'A decided request is 409.',
    postmanBody: { op_id: '{{$guid}}' },
  },
  cohortEdits: {
    key: 'cohortEdits',
    folder: '9. Church Admin: links and invites',
    name: 'Edit requests of a cohort',
    method: 'GET',
    path: '/v1/cohorts/:cohort_id/edit-requests',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description: '«تعديل بيانات»: what each person asked, next to what the Core holds. Logged.',
  },
  approveEdit: {
    key: 'approveEdit',
    folder: '9. Church Admin: links and invites',
    name: 'Approve an edit request',
    method: 'POST',
    path: '/v1/edit-requests/:edit_request_id/approve',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'A profile written in the app changes now; a Church Admin person’s change is sent to ' +
      'Church Admin (person.update_requested). The person is told.',
    postmanBody: { op_id: '{{$guid}}' },
  },
  rejectEdit: {
    key: 'rejectEdit',
    folder: '9. Church Admin: links and invites',
    name: 'Reject an edit request',
    method: 'POST',
    path: '/v1/edit-requests/:edit_request_id/reject',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description: 'With an optional reason the person sees. The person is told.',
    postmanBody: { op_id: '{{$guid}}', reason: 'كلمني الأول' },
  },
  leaderboard: {
    key: 'leaderboard',
    folder: '6. Progress',
    name: "The board of the profile's school year («النقط والترتيب»)",
    method: 'GET',
    path: '/v1/profiles/:profile_id/leaderboard?period=year',
    target: 'api',
    auth: true,
    description:
      'Everyone of the school year who uses the app, highest first, with names, points and ' +
      'where they come from; me is the profile. period: year (since the Nayrouz) or month.',
  },
  servantLeaderboard: {
    key: 'servantLeaderboard',
    folder: '11. Church Admin: follow-up',
    name: 'A school year’s board («ترتيب الفصل»)',
    method: 'GET',
    path: '/v1/leaderboard?study_year=:study_year&period=year',
    target: 'api',
    auth: true,
    bearerVariable: servant,
    description:
      'The years of the people you follow (study_years); study_year picks one. Your people ' +
      'carry person_ref. Logged in access_log.',
  },
  signOut: {
    key: 'signOut',
    folder: '2. Auth',
    name: 'Sign out («تسجيل الخروج»)',
    method: 'POST',
    path: '/v1/auth/sign-out',
    target: 'api',
    auth: true,
    description:
      'Ends this session on the server: its refresh token stops working. With device_id, ' +
      'this install stops receiving pushes too. Again: 204, nothing changes.',
    postmanBody: { op_id: '{{$guid}}', device_id: '{{device_id}}' },
  },
  deleteAccount: {
    key: 'deleteAccount',
    apps: ['makhdoum-app'],
    folder: '2. Auth',
    name: 'Delete the account («احذف حسابي»)',
    method: 'DELETE',
    path: '/v1/account',
    target: 'api',
    auth: true,
    description:
      'For good: the account, its sessions and devices, and the data of every profile no other ' +
      'account opens. confirm must be DELETE. The app then deletes its Firebase user.',
    postmanBody: { op_id: '{{$guid}}', confirm: 'DELETE' },
  },
  readFacts: {
    key: 'readFacts',
    folder: '3. Profiles',
    name: 'What the person set: deacon, married, photo',
    method: 'GET',
    path: '/v1/profiles/:profile_id/facts',
    target: 'api',
    auth: true,
    description: 'Also in GET …/about, with photo_url.',
  },
  setFacts: {
    key: 'setFacts',
    folder: '3. Profiles',
    name: 'Set deacon, married and marriage date',
    method: 'PUT',
    path: '/v1/profiles/:profile_id/facts',
    target: 'api',
    auth: true,
    description: 'Absent keeps a value, null clears it. A marriage date needs married true.',
    postmanBody: { op_id: '{{$guid}}', deacon: true, married: false },
  },
  setPhoto: {
    key: 'setPhoto',
    folder: '3. Profiles',
    name: 'Set the photo (the image itself as the body)',
    method: 'PUT',
    path: '/v1/profiles/:profile_id/photo?op_id=:op_id',
    target: 'api',
    auth: true,
    description:
      'Content-Type image/jpeg, image/png or image/webp, at most 300 KB: shrink it in the app ' +
      'first. 422 for another type, bytes that are not that type, or a larger file.',
    postmanFile: 'image/jpeg',
  },
  readPhoto: {
    key: 'readPhoto',
    folder: '3. Profiles',
    name: 'The photo',
    method: 'GET',
    path: '/v1/profiles/:profile_id/photo',
    target: 'api',
    auth: true,
    description: "The image, for the profile's own accounts only. 404 without one.",
  },
  deletePhoto: {
    key: 'deletePhoto',
    folder: '3. Profiles',
    name: 'Remove the photo',
    method: 'DELETE',
    path: '/v1/profiles/:profile_id/photo',
    target: 'api',
    auth: true,
    description: '204.',
  },
} satisfies Record<string, Endpoint>;

export type EndpointKey = keyof typeof ENDPOINTS;
