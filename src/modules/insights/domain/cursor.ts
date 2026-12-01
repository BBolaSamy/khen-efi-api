/**
 * The people list's page cursor (S-102): the last row's name and id, opaque to the client
 * (base64url JSON). Anything else is refused, never guessed.
 */
export interface PeopleCursor {
  name: string;
  profileId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(c: PeopleCursor): string {
  return Buffer.from(JSON.stringify([c.name, c.profileId]), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): PeopleCursor | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [name, profileId] = value as unknown[];
    if (typeof name !== 'string' || typeof profileId !== 'string' || !UUID.test(profileId))
      return null;
    return { name, profileId };
  } catch {
    return null;
  }
}
