/**
 * Port: what a follower may read of someone's notebook (design section 9). Implemented by
 * notebook, which owns the days and sacrament dates; supervision, which may not import
 * notebook, resolves it at runtime. Only progress-shaped fields exist here: no writing,
 * no free text, nothing kept on the device.
 */
export interface FollowerDayItem {
  key: string;
  type: 'check' | 'count';
  target: number;
  value: number;
  core: boolean;
}

export interface FollowerDay {
  day: string;
  items: FollowerDayItem[];
  complete: boolean;
  progress: {
    streak: number;
    longestStreak: number;
    level: number;
    part: number;
    completeDays: number;
    daysNeeded: number;
    tree: {
      stage: number;
      shape: string | null;
      shapePart: number | null;
      shapeParts: number | null;
      enduresDays: number | null;
      daysOnTree: number;
      nextStageFrom: number | null;
      thirsty: boolean;
      thirst: {
        level: number;
        state: 'none' | 'watered' | 'thirsty' | 'wilting' | 'last_day' | 'dead';
        hours: number | null;
        since: Date | null;
        diesAt: Date | null;
      };
      fruits: number;
      branches: number;
      dead: boolean;
      plantedOn: string | null;
    };
  };
}

export interface DayPoints {
  itemsDone: number;
  completeDays: number;
  values: { mark: number; complete_day: number; finished_book: number };
}

export interface NotebookReader {
  /** One day of the profile, read-only. Runs in system mode for the profile's church. */
  dayForFollower(profileId: string, day: string, now: Date): Promise<FollowerDay>;
  /** Complete, marked or neither, for every day of a range (at most 93 days). */
  daysForFollower(
    profileId: string,
    from: string,
    to: string,
  ): Promise<{ day: string; complete: boolean; marked: boolean }[]>;
  /**
   * Items reached and complete days of each profile between two days, both included, with
   * what each thing is worth by the profile's program version (the points board, S-086).
   * Every profile asked for is in the answer, with zeros when it has no day.
   */
  pointsBetween(profileIds: string[], from: string, to: string): Promise<Map<string, DayPoints>>;
  /** The latest communion of several profiles, in one query (a class list). */
  lastCommunions(profileIds: string[]): Promise<Map<string, string>>;
  /** The latest confession of several profiles, in one query (the servant's digest). */
  lastConfessions(profileIds: string[]): Promise<Map<string, string>>;
  /** The latest confession and communion dates, from any source. */
  lastSacraments(
    profileId: string,
  ): Promise<{ confession: string | null; communion: string | null }>;
}

export const NOTEBOOK_READER = Symbol('NOTEBOOK_READER');
