/**
 * The tree of program version 5: the owner's rules of 27 November 2026 ("قواعد الشجرة
 * الجديدة"). Thirty growth stages, each with the complete day it starts from and how many
 * days it lasts without water; fifteen thirst levels. The same data is published in the
 * version 5 migration; versions 1 to 4 are read with it (definition.ts).
 *
 * `name` is the shape the app draws (seed, sprout ...), `part` of `parts` its step within it.
 */
export interface TreeStageRule {
  stage: number;
  name: string;
  part: number;
  parts: number;
  from_complete_days: number;
  endures_days: number;
}

const shape = (
  name: string,
  enduresDays: number[],
  fromCompleteDays: number[],
): Omit<TreeStageRule, 'stage'>[] =>
  fromCompleteDays.map((from, i) => ({
    name,
    part: i + 1,
    parts: fromCompleteDays.length,
    from_complete_days: from,
    endures_days: enduresDays[i]!,
  }));

const STAGES: Omit<TreeStageRule, 'stage'>[] = [
  ...shape('seed', [7, 7], [1, 2]),
  ...shape('sprout', [7, 7, 7], [3, 5, 7]),
  ...shape('seedling', [6, 6, 6], [10, 14, 19]),
  ...shape('young_tree', [5, 5, 5], [25, 32, 40]),
  ...shape('leafy_tree', [4, 4, 4, 4], [50, 61, 73, 87]),
  ...shape('big_tree', [4, 4, 4, 4, 4], [102, 119, 138, 159, 182]),
  ...shape('fruiting_tree', [4, 4, 4, 4, 4], [208, 237, 270, 307, 349]),
  ...shape('perennial_tree', [4, 4, 4, 4, 4], [397, 452, 516, 600, 730]),
];

export const TREE_V5 = {
  stages: STAGES.map((s, i) => ({ stage: i + 1, ...s })) as TreeStageRule[],
  /** Level 1 is watered; the last level is death (the formula divides by levels - 1). */
  thirst_levels: 15,
};
