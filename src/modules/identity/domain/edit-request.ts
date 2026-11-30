import {
  FULL_NAME_PROBLEM,
  isFullName,
  isPastDay,
  PAST_DAY_PROBLEM,
  tidyName,
} from './form-fields';
import { normalizePhone } from './normalize';

/**
 * What a person may ask to change about themselves (S-083, the design's «اطلب تعديل بياناتك»):
 * the fields of the join form. Pure rules: no I/O.
 */
export const EDITABLE_FIELDS = [
  'name',
  'birth_date',
  'gender',
  'study_year',
  'phone',
  'father_phone',
  'mother_phone',
] as const;
export type EditField = (typeof EDITABLE_FIELDS)[number];

export interface EditValues {
  name?: string;
  birth_date?: string;
  gender?: 'male' | 'female';
  study_year?: number;
  phone?: string;
  /** null clears it. */
  father_phone?: string | null;
  mother_phone?: string | null;
}

export interface FieldProblem {
  field: string;
  problems: string[];
}

/**
 * Checks and normalizes what was asked: the name in Arabic letters (two to six words), a
 * birth date that has passed, a school year 1-18, Egyptian mobile numbers. Unknown fields
 * are refused by the API before this.
 */
export function checkEdit(
  raw: EditValues,
  today: string,
): { values: EditValues; problems: FieldProblem[] } {
  const values: EditValues = {};
  const problems: FieldProblem[] = [];
  const refuse = (field: string, problem: string) => problems.push({ field, problems: [problem] });

  if (raw.name !== undefined) {
    if (!isFullName(raw.name)) refuse('name', FULL_NAME_PROBLEM);
    else values.name = tidyName(raw.name);
  }
  if (raw.birth_date !== undefined) {
    if (!isPastDay(raw.birth_date, today)) refuse('birth_date', PAST_DAY_PROBLEM);
    else values.birth_date = raw.birth_date;
  }
  if (raw.gender !== undefined) {
    if (raw.gender !== 'male' && raw.gender !== 'female')
      refuse('gender', 'gender must be male or female');
    else values.gender = raw.gender;
  }
  if (raw.study_year !== undefined) {
    if (!Number.isInteger(raw.study_year) || raw.study_year < 1 || raw.study_year > 18) {
      refuse('study_year', 'study_year must be 1 to 18');
    } else values.study_year = raw.study_year;
  }
  const phone = (field: 'phone' | 'father_phone' | 'mother_phone', nullable: boolean) => {
    const value = raw[field];
    if (value === undefined) return;
    if (value === null) {
      if (nullable) values[field] = null as never;
      else refuse(field, `${field} cannot be cleared`);
      return;
    }
    const normalized = normalizePhone(value);
    if (!normalized) refuse(field, `${field} must be an Egyptian mobile number`);
    else values[field] = normalized;
  };
  phone('phone', false);
  phone('father_phone', true);
  phone('mother_phone', true);
  return { values, problems };
}

/** Only the fields that differ from what the profile holds now. */
export function changedFields(current: EditValues, asked: EditValues): EditValues {
  const out: EditValues = {};
  for (const field of EDITABLE_FIELDS) {
    const value = asked[field];
    if (value === undefined) continue;
    if ((current[field] ?? null) !== value) (out as Record<string, unknown>)[field] = value;
  }
  return out;
}
