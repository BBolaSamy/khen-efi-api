/**
 * Medals: only the server awards; a medal is never taken back (design section 8).
 * NOT E3traf's badges.ts (its source is missing): conditions are data in medal_def.
 */
export type ConditionType = 'longest_streak' | 'complete_days' | 'tree_stage' | 'fruits' | 'level';

export interface MedalCondition {
  type: ConditionType;
  at_least: number;
}

export interface MedalDefinition {
  key: string;
  category: string;
  grade: 'bronze' | 'silver' | 'gold' | 'diamond';
  condition: MedalCondition;
  sortOrder: number;
}

/** What a profile has reached, for judging conditions. */
export interface MedalFacts {
  longestStreak: number;
  completeDays: number;
  treeStage: number;
  fruits: number;
  level: number;
}

const FACT: Record<ConditionType, keyof MedalFacts> = {
  longest_streak: 'longestStreak',
  complete_days: 'completeDays',
  tree_stage: 'treeStage',
  fruits: 'fruits',
  level: 'level',
};

/** How far the profile is toward a condition: its value now, capped at the goal. */
export function progressToward(
  condition: MedalCondition,
  facts: MedalFacts,
): { value: number; goal: number } | null {
  const fact = FACT[condition.type];
  if (fact === undefined) return null;
  return { value: Math.min(facts[fact], condition.at_least), goal: condition.at_least };
}

export function isMet(condition: MedalCondition, facts: MedalFacts): boolean {
  const fact = FACT[condition.type];
  return fact !== undefined && facts[fact] >= condition.at_least;
}

/** Medals whose condition is met and that the profile does not hold yet, in display order. */
export function newlyEarned(
  definitions: MedalDefinition[],
  held: ReadonlySet<string>,
  facts: MedalFacts,
): MedalDefinition[] {
  return definitions
    .filter((d) => !held.has(d.key) && isMet(d.condition, facts))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}
