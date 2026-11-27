import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { dateToDay, Day, dayToDate } from '../../../platform/time/day';
import { EMPTY_PROGRESS, ProgressState } from '../domain/progress-state';

interface ProgressRow {
  current_streak: number;
  longest_streak: number;
  last_counted_day: Date | null;
  complete_days: number;
  tree_planted_on: Date | null;
  tree_stage: number;
  tree_complete_days: number;
  tree_stage_days: number;
  tree_run: number;
  tree_last_complete_day: Date | null;
  tree_fruits: number;
  tree_branches: number;
  tree_missed_in_row: number;
  tree_dead: boolean;
  trees_planted: number;
  part_complete_days: number;
  closed_through: Date | null;
}

const day = (d: Date | null): Day | null => (d ? dateToDay(d) : null);
const date = (d: Day | null): Date | null => (d ? dayToDate(d) : null);

/** progress: one row per profile, under row-level security. */
@Injectable()
export class ProgressRepository {
  constructor(private readonly db: Db) {}

  async find(profileId: string): Promise<ProgressState> {
    const [row] = await this.db.client.$queryRaw<ProgressRow[]>`
      SELECT * FROM progress WHERE profile_id = ${profileId}::uuid`;
    return row ? this.toState(row) : structuredClone(EMPTY_PROGRESS);
  }

  /** Several profiles in one query (system mode); a missing row is empty progress. */
  async findMany(profileIds: string[]): Promise<Map<string, ProgressState>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.$queryRaw<(ProgressRow & { profile_id: string })[]>`
      SELECT * FROM progress WHERE profile_id = ANY(${profileIds}::uuid[])`;
    return new Map(rows.map((r) => [r.profile_id, this.toState(r)]));
  }

  /**
   * Deletes the profile's progress and medals. A medal award is never taken back, except
   * when a whole profile's data is erased: the trigger allows it under app.erasing_profile.
   */
  async erase(profileId: string): Promise<{ progress: number; medals: number }> {
    await this.db.client.$queryRaw`SELECT set_config('app.erasing_profile', 'on', true)`;
    const medals = await this.db.client.medalAward.deleteMany({ where: { profileId } });
    await this.db.client.$queryRaw`SELECT set_config('app.erasing_profile', '', true)`;
    const progress = await this.db.client.progress.deleteMany({ where: { profileId } });
    return { progress: progress.count, medals: medals.count };
  }

  /** The row locked until the transaction ends (created first if missing). */
  async lock(tenantId: string, profileId: string): Promise<ProgressState> {
    await this.db.client.$executeRaw`
      INSERT INTO progress (tenant_id, profile_id) VALUES (${tenantId}::uuid, ${profileId}::uuid)
      ON CONFLICT (profile_id) DO NOTHING`;
    const [row] = await this.db.client.$queryRaw<ProgressRow[]>`
      SELECT * FROM progress WHERE profile_id = ${profileId}::uuid FOR UPDATE`;
    if (!row) throw new Error('progress row vanished under its lock');
    return this.toState(row);
  }

  async save(tenantId: string, profileId: string, state: ProgressState): Promise<void> {
    const { streak, tree } = state;
    const data = {
      currentStreak: streak.current,
      longestStreak: streak.longest,
      lastCountedDay: date(streak.lastCountedDay),
      completeDays: streak.completeDays,
      treePlantedOn: date(tree.plantedOn),
      treeStage: tree.stage,
      treeCompleteDays: tree.completeDays,
      treeStageDays: tree.stageDays,
      treeRun: tree.run,
      treeLastCompleteDay: date(tree.lastCompleteDay),
      treeFruits: tree.fruits,
      treeBranches: tree.branches,
      treeMissedInRow: tree.missedInRow,
      treeDead: tree.dead,
      treesPlanted: tree.treesPlanted,
      partCompleteDays: state.partCompleteDays,
      closedThrough: date(state.closedThrough),
    };
    await this.db.client.progress.upsert({
      where: { profileId },
      update: data,
      create: { tenantId, profileId, ...data },
    });
  }

  private toState(row: ProgressRow): ProgressState {
    return {
      streak: {
        current: row.current_streak,
        longest: row.longest_streak,
        lastCountedDay: day(row.last_counted_day),
        completeDays: row.complete_days,
      },
      tree: {
        plantedOn: day(row.tree_planted_on),
        stage: row.tree_stage,
        completeDays: row.tree_complete_days,
        stageDays: row.tree_stage_days,
        run: row.tree_run,
        lastCompleteDay: day(row.tree_last_complete_day),
        fruits: row.tree_fruits,
        branches: row.tree_branches,
        missedInRow: row.tree_missed_in_row,
        dead: row.tree_dead,
        treesPlanted: row.trees_planted,
      },
      partCompleteDays: row.part_complete_days,
      closedThrough: day(row.closed_through),
    };
  }

  /**
   * Profiles with a living tree and no complete day today, a batch at a time in profile id
   * order (system mode: one church). Missing today would make the tree thirsty or kill it.
   */
  async treesAtRisk(today: Day, after: string | null, limit: number): Promise<string[]> {
    const rows = await this.db.client.$queryRaw<{ profile_id: string }[]>`
      SELECT profile_id FROM progress
       WHERE tree_planted_on IS NOT NULL AND NOT tree_dead
         AND (tree_last_complete_day IS NULL OR tree_last_complete_day < ${dayToDate(today)}::date)
         AND (${after}::uuid IS NULL OR profile_id > ${after}::uuid)
       ORDER BY profile_id
       LIMIT ${limit}`;
    return rows.map((r) => r.profile_id);
  }
}
