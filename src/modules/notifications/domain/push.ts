/** A push to the makhdoum app (design section 13). */
export interface PushMessage {
  title: string;
  body: string;
  /** Always carries profile_id, so a tap opens the app on that profile. */
  data: Record<string, string>;
}

export const FCM_BATCH = 500;

/**
 * A key FCM reserves in `data` (HTTP v1 `Message.data`): "from", "message_type", and any key
 * starting with "google" or "gcm". FCM refuses the whole message with one of them.
 */
export function isReservedDataKey(key: string): boolean {
  const k = key.toLowerCase();
  return k === 'from' || k === 'message_type' || k.startsWith('google') || k.startsWith('gcm');
}

/**
 * The message for one profile: high priority, grouped per profile on the phone. A reserved
 * key in `extra` is left out, so one wrong key never stops the push.
 */
export function pushFor(
  profileId: string,
  kind: string,
  title: string,
  body: string,
  extra: Record<string, string> = {},
): PushMessage {
  const allowed = Object.entries(extra).filter(([key]) => !isReservedDataKey(key));
  return { title, body, data: { ...Object.fromEntries(allowed), profile_id: profileId, kind } };
}

export function batches<T>(items: T[], size = FCM_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** FCM error codes that mean the token will never work again. */
export const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/** FCM v1 answers a malformed token and a malformed message with this same code. */
const INVALID_ARGUMENT = 'messaging/invalid-argument';

/** What FCM says when the token itself is malformed. */
const TOKEN_AT_FAULT = /registration token/i;

/** FCM's answer for one token of a multicast. */
export interface SendOutcome {
  success: boolean;
  error?: { code: string; message: string };
}

/**
 * The tokens FCM says will never work again, from its answers in the tokens' order.
 * `invalid-argument` means a dead token only when FCM blames the registration token;
 * otherwise the message is at fault (a reserved data key, a payload too big) and every
 * device is kept.
 */
export function deadTokens(tokens: string[], outcomes: SendOutcome[]): string[] {
  return tokens.filter((_, i) => {
    const error = outcomes[i]?.error;
    if (!error) return false;
    if (DEAD_TOKEN_CODES.has(error.code)) return true;
    return error.code === INVALID_ARGUMENT && TOKEN_AT_FAULT.test(error.message);
  });
}
