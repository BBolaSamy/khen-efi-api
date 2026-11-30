import type { Day } from '../../../platform/time/day';
import { nameWords } from './normalize';

/**
 * Matching what a guardian typed against people synced from Church Admin (design section 7).
 * The phone and the birth date decide; the name confirms.
 */
export interface TypedEntry {
  /** As typed: three or four names. */
  name: string;
  birthDate: Day;
  /** HMAC of the typed phone. */
  phoneHash: string;
}

export interface Candidate {
  personRef: string;
  /** The person's full name as Church Admin holds it. */
  name: string;
  birthDate: Day | null;
  /** HMACs of the person's numbers and of the father's and mother's in the family. */
  phoneHashes: string[];
}

export type Tier = 'high' | 'medium' | 'weak';

export interface MatchResult {
  tier: Tier;
  /** The one candidate when the tier is high, or medium with a single candidate. */
  candidate: Candidate | null;
  /** Every candidate that reached medium or high, for the servant to choose from. */
  candidates: Candidate[];
}

/** Two normalized words match: equal, or (from four letters) one letter different or two swapped. */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4 || a.length !== b.length) return false;
  const diffs: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diffs.push(i);
  if (diffs.length === 1) return true;
  if (diffs.length === 2) {
    const [i, j] = diffs as [number, number];
    return j === i + 1 && a[i] === b[j] && a[j] === b[i];
  }
  return false;
}

/** How many of the first three names match, in order (child, father, grandfather). */
export function matchingNames(typed: string, held: string): number {
  const a = nameWords(typed);
  const b = nameWords(held);
  let count = 0;
  for (let i = 0; i < 3; i++) {
    const x = a[i];
    const y = b[i];
    if (x !== undefined && y !== undefined && wordsMatch(x, y)) count += 1;
  }
  return count;
}

/** One candidate's tier against the entry, before counting candidates. */
export function evaluate(entry: TypedEntry, candidate: Candidate): Tier {
  const phone = candidate.phoneHashes.includes(entry.phoneHash);
  const birth = candidate.birthDate !== null && candidate.birthDate === entry.birthDate;
  const name = matchingNames(entry.name, candidate.name) >= 2;
  if (phone && birth && name) return 'high';
  if ((phone || birth) && name) return 'medium';
  return 'weak';
}

/** The typed first name matches this candidate's first name. */
function sameFirstName(entry: TypedEntry, candidate: Candidate): boolean {
  const typed = nameWords(entry.name)[0];
  const held = nameWords(candidate.name)[0];
  return typed !== undefined && held !== undefined && wordsMatch(typed, held);
}

/**
 * High: phone, birth date and at least two of the first three names, and a single candidate
 * at that tier. The Core takes the best (design section 7): one high candidate wins over
 * medium ones, as a brother who shares the parents' number but not the birth date is not the
 * typed child. The name confirms: when the high one's first name differs from the typed one
 * and a medium one's matches it (a sibling's birth date typed by mistake), the servant decides.
 * Medium: phone or birth date with the name, or more than one candidate at the best tier.
 * Weak: anything less.
 */
export function match(
  entry: TypedEntry,
  candidates: Candidate[],
  judge: (entry: TypedEntry, candidate: Candidate) => Tier = evaluate,
): MatchResult {
  const judged = candidates.map((c) => ({ candidate: c, tier: judge(entry, c) }));
  const strong = judged.filter((j) => j.tier !== 'weak');
  if (strong.length === 0) return { tier: 'weak', candidate: null, candidates: [] };
  const high = strong.filter((j) => j.tier === 'high');
  if (high.length === 1 && strong.length > 1) {
    const best = high[0]!.candidate;
    const confirmedElsewhere =
      !sameFirstName(entry, best) &&
      strong.some((j) => j.tier === 'medium' && sameFirstName(entry, j.candidate));
    if (!confirmedElsewhere) return { tier: 'high', candidate: best, candidates: [best] };
  }
  if (strong.length > 1) {
    return { tier: 'medium', candidate: null, candidates: strong.map((j) => j.candidate) };
  }
  const only = strong[0]!;
  return { tier: only.tier, candidate: only.candidate, candidates: [only.candidate] };
}

/**
 * Inside a class invite (design section 7): the search is limited to the class, and a
 * matching name raises each candidate's tier by one step (weak to medium, medium to high).
 */
export function evaluateInCohort(entry: TypedEntry, candidate: Candidate): Tier {
  const tier = evaluate(entry, candidate);
  if (matchingNames(entry.name, candidate.name) < 2) return tier;
  return tier === 'weak' ? 'medium' : 'high';
}
