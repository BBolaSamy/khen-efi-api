/**
 * Port: a follower reads and sets someone's rule (design section 9, "Who sets the rule").
 * Implemented by notebook, which owns rule_version; supervision checks the permission first.
 */
export interface FollowerRuleItem {
  key: string;
  type: 'check' | 'count';
  target: number;
  core: boolean;
}

export interface FollowerRule {
  source: 'program' | 'personal';
  /** The account that set the personal rule; null for the program's default. */
  setByAccountId: string | null;
  effectiveDate: string | null;
  weekdays: { weekday: number; items: FollowerRuleItem[] }[];
  /** Every item the person's stage offers, with its default target: the only ones allowed. */
  offered: FollowerRuleItem[];
  /** A rule already set to start after today, the next one (S-087); null when none. */
  upcoming: {
    source: 'program' | 'personal';
    setByAccountId: string | null;
    effectiveDate: string;
    weekdays: { weekday: number; items: FollowerRuleItem[] }[];
  } | null;
}

export interface NotebookRules {
  ruleForFollower(profileId: string, now: Date): Promise<FollowerRule>;
  /**
   * A new rule version from `effectiveDate` (today or later), set by a follower, and the
   * owner is notified. The same `opId` again returns the rule without a second version.
   */
  setRuleByFollower(input: {
    tenantId: string;
    profileId: string;
    opId: string;
    effectiveDate: string;
    weekdays: { key: string; target: number }[][];
    setByAccountId: string;
    now: Date;
  }): Promise<FollowerRule>;
}

export const NOTEBOOK_RULES = Symbol('NOTEBOOK_RULES');
