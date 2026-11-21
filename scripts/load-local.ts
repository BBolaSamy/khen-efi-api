/**
 * A local stand-in for load/day.js when k6 cannot run (S-077): the same path (refresh, today,
 * three marks, progress) from LOAD_USERS concurrent users for LOAD_SECONDS, against BASE_URL.
 * Prints p50/p95/p99 per call and the error rate; with SERVER_PID, the server's CPU and RAM.
 *
 *   BASE_URL=http://localhost:3000 LOAD_USERS=200 LOAD_SECONDS=60 SERVER_PID=1234 \
 *     npx ts-node --transpile-only scripts/load-local.ts
 */
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const USERS = Number(process.env.LOAD_USERS ?? 200);
const SECONDS = Number(process.env.LOAD_SECONDS ?? 60);
/** Refresh tokens work once: a second run starts further down load/tokens.csv. */
const OFFSET = Number(process.env.LOAD_OFFSET ?? 0);
const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
const times: Record<string, number[]> = {};
let errors = 0;
const failures: Record<string, string> = {};
let calls = 0;

async function timed(
  name: string,
  url: string,
  init: RequestInit,
): Promise<{ ok: boolean; text: string } | null> {
  const started = performance.now();
  calls += 1;
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    (times[name] ??= []).push(performance.now() - started);
    if (!res.ok) {
      errors += 1;
      failures[`${name} ${res.status}`] ??= text.slice(0, 120);
    }
    return { ok: res.ok, text };
  } catch {
    errors += 1;
    return null;
  }
}

async function user(refresh: string, profile: string, until: number) {
  const json = { 'Content-Type': 'application/json' };
  const res = await timed('refresh', `${BASE}/v1/auth/refresh`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({ refresh_token: refresh }),
  });
  if (!res?.ok) return;
  const { access_token } = JSON.parse(res.text) as { access_token?: string };
  const auth = { ...json, Authorization: `Bearer ${access_token}` };
  while (Date.now() < until) {
    await timed('day', `${BASE}/v1/profiles/${profile}/days/${today}`, { headers: auth });
    for (const item of ['prayer_prime', 'prayer_compline', 'bible']) {
      await timed('mark', `${BASE}/v1/profiles/${profile}/days/${today}/marks`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ op_id: randomUUID(), item, value: 1 }),
      });
    }
    await timed('progress', `${BASE}/v1/profiles/${profile}/progress`, { headers: auth });
    await new Promise((r) => setTimeout(r, 200));
  }
}

function sampleServer(pid: string, samples: { cpu: number; rssMb: number }[]) {
  try {
    const [cpu, rss] = execSync(`ps -o %cpu=,rss= -p ${pid}`).toString().trim().split(/\s+/);
    samples.push({ cpu: Number(cpu), rssMb: Number(rss) / 1024 });
  } catch {
    /* the server is gone */
  }
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
};

async function main() {
  const rows = readFileSync('load/tokens.csv', 'utf8').trim().split('\n').slice(1);
  const until = Date.now() + SECONDS * 1000;
  const samples: { cpu: number; rssMb: number }[] = [];
  const timer = process.env.SERVER_PID
    ? setInterval(() => sampleServer(process.env.SERVER_PID!, samples), 1000)
    : null;
  await Promise.all(
    rows.slice(OFFSET, OFFSET + USERS).map((line) => {
      const [refresh, profile] = line.split(',') as [string, string];
      return user(refresh, profile, until);
    }),
  );
  if (timer) clearInterval(timer);
  console.log(
    `users ${USERS}, ${SECONDS} s, ${calls} calls, ${(calls / SECONDS).toFixed(0)} req/s, errors ${errors} (${((errors / Math.max(calls, 1)) * 100).toFixed(2)}%)`,
  );
  console.log('| Call | Count | p50 ms | p95 ms | p99 ms |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const [name, xs] of Object.entries(times)) {
    console.log(
      `| ${name} | ${xs.length} | ${pct(xs, 50).toFixed(1)} | ${pct(xs, 95).toFixed(1)} | ${pct(xs, 99).toFixed(1)} |`,
    );
  }
  for (const [k, v] of Object.entries(failures)) console.log(`failure ${k}: ${v}`);
  if (samples.length > 0) {
    const max = (k: 'cpu' | 'rssMb') => Math.max(...samples.map((s) => s[k])).toFixed(0);
    const avg = (k: 'cpu' | 'rssMb') =>
      (samples.reduce((a, s) => a + s[k], 0) / samples.length).toFixed(0);
    console.log(
      `server CPU avg ${avg('cpu')}% max ${max('cpu')}% (one core = 100%); RSS avg ${avg('rssMb')} MB max ${max('rssMb')} MB`,
    );
  }
}

void main();
