import { isArabicName } from './normalize';

/**
 * The checks the join form and the edit form share (assumption 174: an edit is checked as
 * the join form checks it). Pure rules: no I/O.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day from 1900-01-01 up to today (Cairo), as YYYY-MM-DD. */
export function isPastDay(value: string, today: string): boolean {
  if (!DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === value &&
    value >= '1900-01-01' &&
    value <= today
  );
}

export const PAST_DAY_PROBLEM = 'birth_date must be a past day (YYYY-MM-DD)';
export const FULL_NAME_PROBLEM = 'name must be two to six words in Arabic letters';

/** One space between words, no space at the ends. */
export function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** A full name: two to six words in Arabic letters, at most 120 characters. */
export function isFullName(name: string): boolean {
  const tidy = tidyName(name);
  const words = tidy.split(' ').filter(Boolean).length;
  return isArabicName(tidy) && words >= 2 && words <= 6 && tidy.length <= 120;
}
