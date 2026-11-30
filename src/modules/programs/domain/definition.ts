import { TREE_V5, TreeStageRule } from './tree-rules';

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
  /**
   * The church's calendar decides some days (S-089, as E3traf): `metanoias` is not asked on a
   * Saturday or a Sunday; `fasts` only on a day the church fasts and keeps (no Saturday or
   * Sunday but Holy Saturday). Absent: every day of the rule. Versions before S-089 take it
   * from the key (`metanoia`, `fasting`).
   */
  calendar?: ItemCalendar;
}

export type ItemCalendar = 'metanoias' | 'fasts';

/** The calendar of the items written before the field existed. */
const CALENDAR_BY_KEY: Record<string, ItemCalendar> = { metanoia: 'metanoias', fasting: 'fasts' };

export interface ProgramDefinition {
  items: ProgramItem[];
  levels: { count: number; parts_per_level: number; days_per_part: number; names: string[] };
  tree: {
    /** Version 5: thirty stages, each from a number of complete days, each lasting some days without water. */
    stages: TreeStageRule[];
    /** Thirst levels, from 1 (watered) to this one (dead). Version 5. */
    thirst_levels: number;
    /**
     * Kept in the contract, worked out when read (never stored since version 5): fruit and
     * branches are no more (0, fruit is a stage now), thirst starts after one missed day,
     * and a tree on its first stage dies after its days without water plus the day they began.
     */
    fruit_after_streak: number;
    branch_every_complete_days: number;
    thirsty_after_missed_days: number;
    dies_after_missed_days: number;
  };
  streak: { counted_items: string[]; milestones: { first: number[]; every: number } };
  /** Arabic notification texts by kind (version 3); the first name is put before each. */
  notifications?: Record<string, string>;
  /** Days without a sacrament after which the Sunday reminder goes out (version 3). */
  reminders: { communion_days: number; confession_days: number };
  /**
   * What each thing is worth on the points board (S-086): each item of a day's rule that
   * reached its target, a complete day on top, and a finished book. Absent: the design's
   * values. Attendance is not counted yet.
   */
  points: PointValues;
}

export interface PointValues {
  mark: number;
  complete_day: number;
  finished_book: number;
}

/** The app design's values (27 November 2026): 1 a mark, 2 a complete day, 10 a book. */
export const POINT_DEFAULTS: PointValues = { mark: 1, complete_day: 2, finished_book: 10 };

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
 * The tree of a stored version. Versions 1 to 4 were published with the assumed six-stage
 * tree; the owner replaced it on 27 November 2026 for every profile, so they read version 5's
 * tree (tree-rules.ts). The contract's older fields are worked out from the stages.
 */
function readTree(stored: unknown): ProgramDefinition['tree'] {
  const raw = stored as Partial<ProgramDefinition['tree']> | undefined;
  const tree = raw && raw.thirst_levels !== undefined ? raw : TREE_V5;
  const { stages, thirst_levels } = tree as { stages: TreeStageRule[]; thirst_levels: number };
  if (!Array.isArray(stages) || stages.length === 0) fail('tree needs stages');
  stages.forEach((s, i) => {
    if (s.stage !== i + 1) fail('tree stages are numbered from 1 in order');
    if (typeof s.name !== 'string' || !KEY.test(s.name)) fail(`bad tree stage name ${s.name}`);
    if (!positiveInt(s.part) || !positiveInt(s.parts) || s.part > s.parts) {
      fail(`tree stage ${s.stage} needs part of parts`);
    }
    if (!positiveInt(s.endures_days)) fail(`tree stage ${s.stage} needs endures_days`);
    const prev = stages[i - 1];
    if (prev && s.from_complete_days <= prev.from_complete_days) fail('tree thresholds must rise');
  });
  if (stages[0]!.from_complete_days !== 1) fail('the first tree stage starts at 1 complete day');
  if (!Number.isInteger(thirst_levels) || thirst_levels < 2) fail('tree needs thirst_levels');
  return {
    stages: stages.map((s) => ({ ...s })),
    thirst_levels,
    fruit_after_streak: 0,
    branch_every_complete_days: 0,
    thirsty_after_missed_days: 1,
    dies_after_missed_days: stages[0]!.endures_days + 1,
  };
}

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
    if (item.calendar === undefined && CALENDAR_BY_KEY[item.key]) {
      item.calendar = CALENDAR_BY_KEY[item.key];
    }
    if (item.calendar !== undefined && item.calendar !== 'metanoias' && item.calendar !== 'fasts') {
      fail(`calendar of ${item.key} must be metanoias or fasts`);
    }
  }
  if (!d.items.some((i) => i.core)) fail('at least one item must be core');

  d.tree = readTree(d.tree);
  // Versions before 3 have no reminders: they read version 3's values. Missing templates are
  // left missing: the composer falls back to a default and logs it.
  d.reminders = { ...REMINDER_DEFAULTS, ...(d.reminders ?? {}) };
  d.points = { ...POINT_DEFAULTS, ...(d.points ?? {}) };
  const { levels, streak } = d;
  if (!levels || !positiveInt(levels.count) || !positiveInt(levels.parts_per_level)) {
    fail('levels need count and parts_per_level');
  }
  if (!positiveInt(levels.days_per_part)) fail('levels need days_per_part');
  if (!Array.isArray(levels.names) || levels.names.length !== levels.count) {
    fail('one name per level');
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
  const nonNegative = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  if (![d.points.mark, d.points.complete_day, d.points.finished_book].every(nonNegative)) {
    fail('points need whole numbers, 0 or more');
  }
  const { first, every } = streak.milestones ?? {};
  if (!Array.isArray(first) || !first.every(positiveInt) || !positiveInt(every)) {
    fail('streak milestones need first and every');
  }
  return d;
}
