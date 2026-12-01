import { statusClass, summarize, TrafficTally } from './traffic';

describe('API traffic counts (S-104)', () => {
  const hit = (over: Partial<Parameters<TrafficTally['add']>[0]> = {}) => ({
    day: '2026-12-01',
    clientApp: 'makhdoum-app',
    method: 'GET',
    route: '/v1/profiles',
    status: 200,
    ms: 10,
    ...over,
  });

  it('groups by day, app, method, route and status class, summing the time', () => {
    const t = new TrafficTally();
    t.add(hit());
    t.add(hit({ status: 204, ms: 30 }));
    t.add(hit({ status: 404 }));
    t.add(hit({ clientApp: 'core-admin' }));
    const rows = t.drain();
    expect(rows).toHaveLength(3);
    expect(rows).toContainEqual(
      expect.objectContaining({
        clientApp: 'makhdoum-app',
        statusClass: 2,
        requests: 2,
        totalMs: 40,
      }),
    );
    expect(t.drain()).toEqual([]);
  });

  it('puts back what a failed flush took, merged with what came after', () => {
    const t = new TrafficTally();
    t.add(hit());
    const taken = t.drain();
    t.add(hit({ ms: 5 }));
    t.restore(taken);
    expect(t.drain()).toEqual([expect.objectContaining({ requests: 2, totalMs: 15 })]);
  });

  it('maps statuses to classes', () => {
    expect([101, 200, 302, 422, 503, 700].map(statusClass)).toEqual([1, 2, 3, 4, 5, 5]);
  });

  it('summarizes every day of the range, the apps and the busiest routes', () => {
    const t = new TrafficTally();
    t.add(hit({ ms: 10 }));
    t.add(hit({ ms: 30, status: 500 }));
    t.add(hit({ route: '/health', clientApp: 'none', status: 401 }));
    const s = summarize(t.drain(), ['2026-11-30', '2026-12-01']);
    expect(s.days).toEqual([
      { day: '2026-11-30', requests: 0, client_errors: 0, server_errors: 0, avg_ms: 0 },
      { day: '2026-12-01', requests: 3, client_errors: 1, server_errors: 1, avg_ms: 17 },
    ]);
    expect(s.apps).toEqual([
      { client_app: 'makhdoum-app', requests: 2 },
      { client_app: 'none', requests: 1 },
    ]);
    expect(s.routes[0]).toEqual({
      method: 'GET',
      route: '/v1/profiles',
      requests: 2,
      client_errors: 0,
      server_errors: 1,
      avg_ms: 20,
    });
  });
});
