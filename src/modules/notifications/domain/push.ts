/** A push to the makhdoum app (design section 13). */
export interface PushMessage {
  title: string;
  body: string;
  /** Always carries profile_id, so a tap opens the app on that profile. */
  data: Record<string, string>;
}

export const FCM_BATCH = 500;

/** The message for one profile: high priority, grouped per profile on the phone. */
export function pushFor(
  profileId: string,
  kind: string,
  title: string,
  body: string,
  extra: Record<string, string> = {},
): PushMessage {
  return { title, body, data: { ...extra, profile_id: profileId, kind } };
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
  'messaging/invalid-argument',
]);
