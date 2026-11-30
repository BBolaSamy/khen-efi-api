import { isPastDay } from './form-fields';
import type { FieldProblem } from './edit-request';

/**
 * What the person sets about themselves from the app (S-087, design section 7: photo, deacon,
 * married and marriage date). Pure rules: no I/O.
 */
export interface ProfileFacts {
  deacon: boolean | null;
  married: boolean | null;
  marriageDate: string | null;
}

export interface FactsInput {
  deacon?: boolean | null;
  married?: boolean | null;
  marriage_date?: string | null;
}

/**
 * The facts after this change: absent fields keep their value, null clears one. A marriage
 * date needs married, and is a past day; not married (or cleared) clears the date.
 */
export function nextFacts(
  before: ProfileFacts,
  input: FactsInput,
  today: string,
): { facts: ProfileFacts; problems: FieldProblem[] } {
  const married = input.married !== undefined ? input.married : before.married;
  let marriageDate = input.marriage_date !== undefined ? input.marriage_date : before.marriageDate;
  const problems: FieldProblem[] = [];
  if (marriageDate !== null && !isPastDay(marriageDate, today)) {
    problems.push({
      field: 'marriage_date',
      problems: ['marriage_date must be a past day (YYYY-MM-DD)'],
    });
  }
  if (married !== true) {
    if (input.marriage_date) {
      problems.push({ field: 'marriage_date', problems: ['marriage_date needs married true'] });
    }
    marriageDate = null;
  }
  return {
    facts: {
      deacon: input.deacon !== undefined ? input.deacon : before.deacon,
      married,
      marriageDate,
    },
    problems,
  };
}

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

/** A photo may weigh this much at most (the app shrinks it first). */
export const PHOTO_MAX_BYTES = 300 * 1024;

/** The image type its first bytes show, or null when it is none of JPEG, PNG or WebP. */
export function imageTypeOf(bytes: Uint8Array): ImageType | null {
  const at = (i: number) => bytes[i];
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (
    bytes.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => at(i) === b)
  ) {
    return 'image/png';
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}
