/**
 * ID tokens in the exact format the Firebase Auth Emulator issues: unsigned (alg "none"),
 * with the project as audience. firebase-admin accepts them only while
 * FIREBASE_AUTH_EMULATOR_HOST is set (test/int/env.ts); it still checks every claim and
 * looks the user up in the running emulator, so the user must exist there.
 */
export function emulatorIdToken(
  projectId: string,
  uid: string,
  options: { issuedAt?: number; expiresInSeconds?: number } = {},
): string {
  const iat = options.issuedAt ?? Math.floor(Date.now() / 1000);
  const header = { alg: 'none', typ: 'JWT' };
  const payload = {
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    auth_time: iat,
    user_id: uid,
    sub: uid,
    iat,
    exp: iat + (options.expiresInSeconds ?? 3600),
    firebase: { identities: {}, sign_in_provider: 'google.com' },
  };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode(header)}.${encode(payload)}.`;
}

export const MAKHDOUM_PROJECT = 'demo-makhdoum';
export const CHURCH_ADMIN_PROJECT = 'demo-church-admin';

const emulatorUrl = () => `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`;

/** Creates (or replaces) a user in the running Auth Emulator for one project. */
export async function emulatorUser(
  projectId: string,
  uid: string,
  options: { disabled?: boolean } = {},
): Promise<void> {
  const base = `${emulatorUrl()}/identitytoolkit.googleapis.com/v1/projects/${projectId}`;
  const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  const created = await fetch(`${base}/accounts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ localId: uid }),
  });
  if (!created.ok && created.status !== 400) {
    throw new Error(`emulator: cannot create ${uid}: ${created.status}`);
  }
  if (options.disabled) {
    const updated = await fetch(`${base}/accounts:update`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ localId: uid, disableUser: true }),
    });
    if (!updated.ok) throw new Error(`emulator: cannot disable ${uid}: ${updated.status}`);
  }
}

/** Removes every user of one project from the Auth Emulator. */
export async function clearEmulator(projectId: string): Promise<void> {
  const res = await fetch(`${emulatorUrl()}/emulator/v1/projects/${projectId}/accounts`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`emulator: cannot clear ${projectId}: ${res.status}`);
}

/** A signed-in user: exists in the emulator, and here is the ID token the app would send. */
export async function signedIn(projectId: string, uid: string): Promise<string> {
  await emulatorUser(projectId, uid);
  return emulatorIdToken(projectId, uid);
}
