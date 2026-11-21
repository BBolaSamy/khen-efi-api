import { Candidate, evaluate, match, MatchResult, Tier, TypedEntry, wordsMatch } from './matching';
import { nameWords } from './normalize';

/** A match that knows twins (design section 7). */
export interface TwinAwareMatch extends MatchResult {
  /** Linked among twins by a near first name: the servant should look. */
  twin: boolean;
  /** The first names to ask the guardian about (twins only), as Church Admin writes them. */
  question: string[] | null;
}

const firstWord = (name: string) => nameWords(name)[0] ?? '';
const heldFirstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

/**
 * Twins share the birth date, a parent's number, and the father's and grandfather's names;
 * only the first name differs.
 */
export function areTwins(candidates: Candidate[]): boolean {
  if (candidates.length < 2) return false;
  const [first, ...rest] = candidates as [Candidate, ...Candidate[]];
  if (first.birthDate === null) return false;
  const lineage = (c: Candidate) => nameWords(c.name).slice(1, 3).join(' ');
  const shared = first.phoneHashes.filter((h) => rest.every((c) => c.phoneHashes.includes(h)));
  return (
    shared.length > 0 &&
    nameWords(first.name).length >= 3 &&
    rest.every((c) => c.birthDate === first.birthDate && lineage(c) === lineage(first))
  );
}

/**
 * Matching, then the twin rule: among twins the first name decides. An exact first name
 * links that twin; a near one that fits only one twin links it and flags "twin"; a near one
 * that fits both asks the guardian, showing the two first names only. `choice` is the
 * guardian's answer to that question.
 */
export function matchWithTwins(
  entry: TypedEntry,
  candidates: Candidate[],
  choice?: string,
  judge: (entry: TypedEntry, candidate: Candidate) => Tier = evaluate,
): TwinAwareMatch {
  const result = match(entry, candidates, judge);
  const plain = { ...result, twin: false, question: null };
  if (result.candidates.length < 2 || !areTwins(result.candidates)) return plain;

  const twins = result.candidates;
  const typed = firstWord(choice ?? entry.name);
  const pick = (candidate: Candidate, twin: boolean): TwinAwareMatch => {
    const alone = match(entry, [candidate], judge);
    return { ...alone, twin, question: null };
  };
  const exact = twins.filter((c) => firstWord(c.name) === typed);
  if (exact.length === 1) return pick(exact[0]!, false);
  // The first names cannot tell them apart: only the servant can.
  if (exact.length > 1) return plain;
  const near = twins.filter((c) => wordsMatch(firstWord(c.name), typed));
  if (near.length === 1) return pick(near[0]!, true);
  const distinct = new Set(near.map((c) => firstWord(c.name))).size === near.length;
  if (near.length > 1 && distinct) {
    return {
      ...result,
      tier: 'medium',
      candidate: null,
      candidates: near,
      twin: true,
      question: near.map((c) => heldFirstName(c.name)),
    };
  }
  return plain;
}
