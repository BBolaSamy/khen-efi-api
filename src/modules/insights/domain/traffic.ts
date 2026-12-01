import type { Day } from '../../../platform/time/day';

/** How long a day's counts are kept (the owner, 1 December 2026). */
export const TRAFFIC_KEEP_DAYS = 400;

/** The route of a request no route matched: its path is never stored, it may carry ids. */
export const UNKNOWN_ROUTE = '(unknown)';

export interface TrafficRow {
  day: Day;
  clientApp: string;
  method: string;
  route: string;
  statusClass: number;
  requests: number;
  totalMs: number;
}

export function statusClass(status: number): number {
  return Math.min(5, Math.max(1, Math.floor(status / 100)));
}

/**
 * Requests counted in memory until the next flush: one row per day, client app, method,
 * route template and status class.
 */
export class TrafficTally {
  private rows = new Map<string, TrafficRow>();

  add(r: {
    day: Day;
    clientApp: string;
    method: string;
    route: string;
    status: number;
    ms: number;
  }): void {
    this.merge({
      day: r.day,
      clientApp: r.clientApp,
      method: r.method,
      route: r.route,
      statusClass: statusClass(r.status),
      requests: 1,
      totalMs: Math.max(0, Math.round(r.ms)),
    });
  }

  /** Everything counted since the last drain; the tally starts again from zero. */
  drain(): TrafficRow[] {
    const out = [...this.rows.values()];
    this.rows = new Map();
    return out;
  }

  /** Puts rows back after a failed flush, so they go with the next one. */
  restore(rows: TrafficRow[]): void {
    for (const r of rows) this.merge({ ...r });
  }

  private merge(r: TrafficRow): void {
    const key = [r.day, r.clientApp, r.method, r.route, r.statusClass].join('\u0000');
    const row = this.rows.get(key);
    if (row) {
      row.requests += r.requests;
      row.totalMs += r.totalMs;
    } else {
      this.rows.set(key, r);
    }
  }
}

export interface TrafficSummary {
  days: {
    day: Day;
    requests: number;
    client_errors: number;
    server_errors: number;
    avg_ms: number;
  }[];
  apps: { client_app: string; requests: number }[];
  routes: {
    method: string;
    route: string;
    requests: number;
    client_errors: number;
    server_errors: number;
    avg_ms: number;
  }[];
}

/** Per day (every day of the range), per app, and per route (busiest first, at most 50). */
export function summarize(rows: TrafficRow[], days: Day[], maxRoutes = 50): TrafficSummary {
  type Acc = { requests: number; client: number; server: number; ms: number };
  const empty = (): Acc => ({ requests: 0, client: 0, server: 0, ms: 0 });
  const add = (a: Acc, r: TrafficRow) => {
    a.requests += r.requests;
    a.ms += r.totalMs;
    if (r.statusClass === 4) a.client += r.requests;
    if (r.statusClass === 5) a.server += r.requests;
  };
  const byDay = new Map(days.map((d) => [d, empty()]));
  const byApp = new Map<string, number>();
  const byRoute = new Map<string, Acc & { method: string; route: string }>();
  for (const r of rows) {
    const d = byDay.get(r.day);
    if (d) add(d, r);
    byApp.set(r.clientApp, (byApp.get(r.clientApp) ?? 0) + r.requests);
    const key = `${r.method} ${r.route}`;
    const acc = byRoute.get(key) ?? { ...empty(), method: r.method, route: r.route };
    add(acc, r);
    byRoute.set(key, acc);
  }
  const avg = (a: Acc) => (a.requests ? Math.round(a.ms / a.requests) : 0);
  const name = (a: { method: string; route: string }) => `${a.method} ${a.route}`;
  return {
    days: days.map((day) => {
      const a = byDay.get(day)!;
      return {
        day,
        requests: a.requests,
        client_errors: a.client,
        server_errors: a.server,
        avg_ms: avg(a),
      };
    }),
    apps: [...byApp]
      .map(([client_app, requests]) => ({ client_app, requests }))
      .sort((a, b) => b.requests - a.requests || a.client_app.localeCompare(b.client_app)),
    routes: [...byRoute.values()]
      .sort((a, b) => b.requests - a.requests || name(a).localeCompare(name(b)))
      .slice(0, maxRoutes)
      .map((a) => ({
        method: a.method,
        route: a.route,
        requests: a.requests,
        client_errors: a.client,
        server_errors: a.server,
        avg_ms: avg(a),
      })),
  };
}
