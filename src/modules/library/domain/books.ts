/**
 * The library's rules (S-082). A book is a Google Drive link the priest shares; the Core keeps
 * the link and its details, never the file. Pure functions: no I/O.
 */

/** A book stays «جديد» for this many days after it was added, until the profile opens it. */
export const FRESH_DAYS = 7;

const DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);
const FILE_ID = /^[A-Za-z0-9_-]{10,200}$/;

/**
 * The Drive file id of a share link, or null when the link is not a Drive file. Accepted:
 * `drive.google.com/file/d/<id>/…`, `drive.google.com/open?id=<id>`, `drive.google.com/uc?id=<id>`
 * and `docs.google.com/<document|presentation|spreadsheets>/d/<id>/…`, over https. A folder
 * is refused: a book is one file.
 */
export function driveFileId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !DRIVE_HOSTS.has(parsed.hostname)) return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const parts = parsed.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (parsed.hostname === 'drive.google.com') {
    if (parts[0] === 'file' && parts[1] === 'd') id = parts[2] ?? null;
    else if (parts.length === 1 && (parts[0] === 'open' || parts[0] === 'uc')) {
      id = parsed.searchParams.get('id');
    }
  } else if (['document', 'presentation', 'spreadsheets'].includes(parts[0] ?? '')) {
    if (parts[1] === 'd') id = parts[2] ?? null;
  }
  return id && FILE_ID.test(id) ? id : null;
}

/** Whole church (no stages), or the profile's stage is one of them. No stage: whole church only. */
export function isForStage(bookStages: string[], stage: string | null): boolean {
  if (bookStages.length === 0) return true;
  return stage !== null && bookStages.includes(stage);
}

/** «جديد»: added in the last FRESH_DAYS days and not opened yet by this profile. */
export function isFresh(addedAt: Date, opened: boolean, now: Date): boolean {
  if (opened) return false;
  return now.getTime() - addedAt.getTime() < FRESH_DAYS * 24 * 60 * 60_000;
}

export interface ReadingState {
  page: number | null;
  finished: boolean;
}

/**
 * The next reading state: a page moves forward or back as the profile says; finished stays
 * finished (a later page does not unfinish it), unless the profile says finished: false.
 */
export function nextReading(
  before: ReadingState | null,
  input: { page?: number | null; finished?: boolean },
): ReadingState {
  return {
    page: input.page !== undefined ? input.page : (before?.page ?? null),
    finished: input.finished !== undefined ? input.finished : (before?.finished ?? false),
  };
}
