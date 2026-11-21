// k6 load test (S-077): the daily path of the makhdoum app at a 2,000-user peak.
//   k6 run -e BASE_URL=https://api.staging.example load/day.js
// load/tokens.csv comes from `npx ts-node --transpile-only scripts/load-seed.ts` against the
// same database. Each virtual user refreshes its own session (the app's sign-in after a
// restart), loads today, marks three items and reads progress.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';

const users = new SharedArray('users', () =>
  open('./tokens.csv')
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => {
      const [refresh, profile] = line.split(',');
      return { refresh, profile };
    }),
);

export const options = {
  scenarios: {
    peak: {
      executor: 'ramping-vus',
      stages: [
        { duration: '2m', target: 500 },
        { duration: '3m', target: 2000 },
        { duration: '5m', target: 2000 },
        { duration: '2m', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:day}': ['p(95)<300'],
    'http_req_duration{name:mark}': ['p(95)<300'],
  },
};

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10); // Cairo, winter
const state = {};

export default function () {
  const user = users[(__VU - 1) % users.length];
  const mine = (state[__VU] = state[__VU] || { refresh: user.refresh, access: null });
  if (!mine.access) {
    const res = http.post(
      `${BASE}/v1/auth/refresh`,
      JSON.stringify({ refresh_token: mine.refresh }),
      {
        headers: { 'Content-Type': 'application/json' },
        tags: { name: 'refresh' },
      },
    );
    if (!check(res, { refreshed: (r) => r.status === 200 })) return;
    mine.refresh = res.json('refresh_token');
    mine.access = res.json('access_token');
  }
  const auth = {
    headers: { Authorization: `Bearer ${mine.access}`, 'Content-Type': 'application/json' },
  };
  const day = http.get(`${BASE}/v1/profiles/${user.profile}/days/${today}`, {
    ...auth,
    tags: { name: 'day' },
  });
  check(day, { 'day 200': (r) => r.status === 200 });
  for (const item of ['prayer_prime', 'prayer_compline', 'bible']) {
    const body = JSON.stringify({ op_id: uuid(), item, value: 1 });
    const mark = http.post(`${BASE}/v1/profiles/${user.profile}/days/${today}/marks`, body, {
      ...auth,
      tags: { name: 'mark' },
    });
    check(mark, { 'mark 200': (r) => r.status === 200 });
    sleep(1);
  }
  const progress = http.get(`${BASE}/v1/profiles/${user.profile}/progress`, {
    ...auth,
    tags: { name: 'progress' },
  });
  check(progress, { 'progress 200': (r) => r.status === 200 });
  sleep(5);
}

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
