import { createHmac, timingSafeEqual } from 'node:crypto';

/** The one envelope of every message to Church Admin (design section 12). */
export interface Envelope {
  id: string;
  type: string;
  occurred_at: string;
  data: Record<string, unknown>;
}

export function envelope(
  deliveryId: string,
  type: string,
  data: Record<string, unknown>,
  at: Date,
): Envelope {
  return { id: `evt_${deliveryId}`, type, occurred_at: at.toISOString(), data };
}

/** `sha256=` and the HMAC-SHA256 of "<timestamp>.<body>" with the shared secret, in hex. */
export function sign(body: string, timestamp: number, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

/**
 * What Church Admin's function does (documented in docs/church-admin-events.md): recompute
 * the signature, compare in constant time, and refuse a timestamp older than five minutes.
 */
export function verify(
  body: string,
  timestamp: number,
  signature: string,
  secret: string,
  now: Date,
  toleranceSeconds = 300,
): boolean {
  if (Math.abs(now.getTime() / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = Buffer.from(sign(body, timestamp, secret));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
