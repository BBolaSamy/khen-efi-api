import { envelope, sign, verify } from './core-events';

const SECRET = 'core-events-test-secret-0123456789abcdef';
const NOW = new Date('2026-11-21T10:00:00Z');
const TS = Math.floor(NOW.getTime() / 1000);

describe('core events', () => {
  it('wrap every message in one envelope', () => {
    expect(envelope('0193-1', 'ping', {}, NOW)).toEqual({
      id: 'evt_0193-1',
      type: 'ping',
      occurred_at: '2026-11-21T10:00:00.000Z',
      data: {},
    });
  });

  it('sign the timestamp and the body; the receiver verifies both', () => {
    const body = JSON.stringify(envelope('1', 'ping', {}, NOW));
    const signature = sign(body, TS, SECRET);
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verify(body, TS, signature, SECRET, NOW)).toBe(true);
    expect(verify(`${body} `, TS, signature, SECRET, NOW)).toBe(false); // body changed
    expect(verify(body, TS + 1, signature, SECRET, NOW)).toBe(false); // timestamp changed
    expect(verify(body, TS, signature, `${SECRET}x`, NOW)).toBe(false); // other secret
    expect(verify(body, TS, signature, SECRET, new Date(NOW.getTime() + 301_000))).toBe(false); // replayed late
  });
});
