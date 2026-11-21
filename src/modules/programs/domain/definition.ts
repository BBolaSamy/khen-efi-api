/** The rules of a program version, as data (design section 8, "configured per stage"). */
export interface ProgramItem {
  key: string;
  type: 'check' | 'count';
  /** The value that fills the item for a day. A check's target is 1. */
  target: number;
  /** Core items decide whether a day is complete. */
  core: boolean;
}

export interface ProgramDefinition {
  items: ProgramItem[];
  levels: { count: number; parts_per_level: number; days_per_part: number; names: string[] };
  tree: {
    stages: { stage: number; name: string; from_complete_days: number }[];
    fruit_after_streak: number;
  };
  streak: { counted_items: string[]; milestones: { first: number[]; every: number } };
}

const KEY = /^[a-z][a-z0-9_]{0,40}$/;

function fail(message: string): never {
  throw new Error(`Invalid program definition: ${message}`);
}

const positiveInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/** Checks a stored definition and returns it typed. A bad version must never reach a day. */
export function parseDefinition(raw: unknown): ProgramDefinition {
  const d = raw as ProgramDefinition;
  if (!d || !Array.isArray(d.items) || d.items.length === 0) fail('items must be a non-empty list');
  const keys = new Set<string>();
  for (const item of d.items) {
    if (!KEY.test(item.key)) fail(`bad item key ${JSON.stringify(item.key)}`);
    if (keys.has(item.key)) fail(`duplicate item ${item.key}`);
    keys.add(item.key);
    if (item.type !== 'check' && item.type !== 'count') fail(`bad type for ${item.key}`);
    if (!positiveInt(item.target)) fail(`bad target for ${item.key}`);
    if (item.type === 'check' && item.target !== 1) fail(`a check item has target 1: ${item.key}`);
    if (typeof item.core !== 'boolean') fail(`core must be true or false: ${item.key}`);
  }
  if (!d.items.some((i) => i.core)) fail('at least one item must be core');

  const { levels, tree, streak } = d;
  if (!levels || !positiveInt(levels.count) || !positiveInt(levels.parts_per_level)) {
    fail('levels need count and parts_per_level');
  }
  if (!positiveInt(levels.days_per_part)) fail('levels need days_per_part');
  if (!Array.isArray(levels.names) || levels.names.length !== levels.count) {
    fail('one name per level');
  }
  if (!tree || !Array.isArray(tree.stages) || tree.stages.length === 0) fail('tree needs stages');
  tree.stages.forEach((s, i) => {
    if (s.stage !== i + 1) fail('tree stages are numbered from 1 in order');
    const prev = tree.stages[i - 1];
    if (prev && s.from_complete_days <= prev.from_complete_days) fail('tree thresholds must rise');
  });
  if (tree.stages[0]?.from_complete_days !== 0) fail('the first tree stage starts at 0');
  if (!positiveInt(tree.fruit_after_streak)) fail('tree needs fruit_after_streak');
  if (!streak || !Array.isArray(streak.counted_items) || streak.counted_items.length === 0) {
    fail('streak needs counted_items');
  }
  for (const key of streak.counted_items) if (!keys.has(key)) fail(`streak counts unknown ${key}`);
  const { first, every } = streak.milestones ?? {};
  if (!Array.isArray(first) || !first.every(positiveInt) || !positiveInt(every)) {
    fail('streak milestones need first and every');
  }
  return d;
}
