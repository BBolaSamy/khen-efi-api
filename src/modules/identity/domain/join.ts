import type { MatchResult } from './matching';

/** What a join attempt becomes (design section 7). */
export type JoinState = 'provisional' | 'pending' | 'not_found';

/** The matched profile, as far as linking at once is concerned. */
export interface TargetState {
  /** Another account already opens it. */
  linked: boolean;
  /** It already has spiritual data (marks, sacraments). */
  hasData: boolean;
}

/**
 * High links at once, provisionally, but only an empty profile nobody opens yet: anything
 * else would expose data on a number that was never verified. Medium waits for the servant.
 */
export function decideJoin(result: MatchResult, target: TargetState | null): JoinState {
  if (result.tier === 'weak') return 'not_found';
  if (result.tier === 'medium' || target === null) return 'pending';
  return target.linked || target.hasData ? 'pending' : 'provisional';
}
