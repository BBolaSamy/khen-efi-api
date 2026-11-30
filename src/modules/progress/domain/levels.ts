/**
 * Levels (design section 8): automatic promotion after a number of complete days.
 * NOT E3traf's code: the rule is section 8's ("8 levels, each with 3 parts of 120 complete
 * days"), with every number taken from the program version.
 */
export interface LevelConfig {
  count: number;
  parts_per_level: number;
  days_per_part: number;
}

export interface LevelPosition {
  level: number;
  part: number;
}

/** The next position when the current part is full; null when not yet, or at the top. */
/**
 * The day the current part became full: its `daysPerPart`-th complete day since the part began,
 * or null. A late mark can make a day the close already passed that day (S-088, owner 30
 * November 2026): the part then moves as if the mark had come on time.
 */
export function partFullOn(
  completeDays: string[],
  levelSince: string,
  daysPerPart: number,
): string | null {
  const inPart = completeDays.filter((d) => d >= levelSince).sort();
  return inPart[daysPerPart - 1] ?? null;
}

export function promotion(
  position: LevelPosition,
  partCompleteDays: number,
  config: LevelConfig,
): LevelPosition | null {
  if (partCompleteDays < config.days_per_part) return null;
  if (position.part < config.parts_per_level)
    return { level: position.level, part: position.part + 1 };
  if (position.level < config.count) return { level: position.level + 1, part: 1 };
  return null;
}
