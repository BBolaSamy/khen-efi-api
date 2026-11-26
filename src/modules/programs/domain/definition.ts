/** The rules of a program version, as data (design section 8, "configured per stage"). */
export interface ProgramItem {
  key: string;
  type: 'check' | 'count';
  /** The value that fills the item for a day. A check's target is 1. */
  target: number;
  /** Core items decide whether a day is complete. */
  core: boolean;
  /**
   * When the push reminder for this item goes out by default, "HH:00" Cairo (version 4);
   * null or absent: no reminder unless the profile sets a time. Design section 13.
   */
  reminder_time?: string | null;
}

export interface ProgramDefinition {
  items: ProgramItem[];
  levels: { count: number; parts_per_level: number; days_per_part: number; names: string[] };
  tree: {
    stages: { stage: number; name: string; from_complete_days: number }[];
    /** Complete days in a row that give a fruit. */
    fruit_after_streak: number;
    /** A new branch every N complete days on the tree (version 2). */
    branch_every_complete_days: number;
    /** The tree is thirsty after this many missed days in a row (version 2). */
    thirsty_after_missed_days: number;
    /** The tree dies after this many missed days in a row (version 2). */
    dies_after_missed_days: number;
  };
  streak: { counted_items: string[]; milestones: { first: number[]; every: number } };
  /** Arabic notification texts by kind (version 3); the first name is put before each. */
  notifications?: Record<string, string>;
  /** Days without a sacrament after which the Sunday reminder goes out (version 3). */
  reminders: { communion_days: number; confession_days: number };
}

const KEY = /^[a-z][a-z0-9_]{0,40}$/;
/** A reminder time: a whole hour in Cairo, as every timed notification (design section 13). */
export const HOUR = /^([01]\d|2[0-3]):00$/;

function fail(message: string): never {
  throw new Error(`Invalid program definition: ${message}`);
}

const positiveInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/** Sunday reminder periods (version 3); E3traf's 7 and 30 days per section 8. */
const REMINDER_DEFAULTS = { communion_days: 7, confession_days: 30 };

/**
 * Tree thresholds added in version 2. Version 1 was published without them and reads them
 * as these values, which version 2 publishes as data. NOT E3traf's values (assumption 42).
 */
const TREE_V2_DEFAULTS = {
  branch_every_complete_days: 30,
  thirsty_after_missed_days: 1,
  dies_after_missed_days: 7,
};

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
    const time = item.reminder_time;
    if (time !== undefined && time !== null && (typeof time !== 'string' || !HOUR.test(time))) {
      fail(`reminder_time of ${item.key} must be HH:00`);
    }
  }
  if (!d.items.some((i) => i.core)) fail('at least one item must be core');

  if (d.tree) d.tree = { ...TREE_V2_DEFAULTS, ...d.tree };
  // Versions before 3 have no reminders: they read version 3's values. Missing templates are
  // left missing: the composer falls back to a default and logs it.
  d.reminders = { ...REMINDER_DEFAULTS, ...(d.reminders ?? {}) };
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
  for (const key of Object.keys(TREE_V2_DEFAULTS) as (keyof typeof TREE_V2_DEFAULTS)[]) {
    if (!positiveInt(tree[key])) fail(`tree needs ${key}`);
  }
  if (tree.dies_after_missed_days <= tree.thirsty_after_missed_days) {
    fail('a tree is thirsty before it dies');
  }
  if (!streak || !Array.isArray(streak.counted_items) || streak.counted_items.length === 0) {
    fail('streak needs counted_items');
  }
  for (const key of streak.counted_items) if (!keys.has(key)) fail(`streak counts unknown ${key}`);
  for (const [kind, text] of Object.entries(d.notifications ?? {})) {
    if (typeof text !== 'string' || text.trim() === '') fail(`empty template for ${kind}`);
  }
  if (!positiveInt(d.reminders.communion_days) || !positiveInt(d.reminders.confession_days)) {
    fail('reminders need communion_days and confession_days');
  }
  const { first, every } = streak.milestones ?? {};
  if (!Array.isArray(first) || !first.every(positiveInt) || !positiveInt(every)) {
    fail('streak milestones need first and every');
  }
  return d;
}
