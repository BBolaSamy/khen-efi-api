import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { dateToDay, dayToDate } from '../../../shared/day';
import { EMPTY_STREAK, StreakState } from '../domain/streak';

/** progress: one row per profile, under row-level security. */
@Injectable()
export class ProgressRepository {
  constructor(private readonly db: Db) {}

  async find(profileId: string): Promise<StreakState> {
    const row = await this.db.client.progress.findUnique({ where: { profileId } });
    return row ? this.toState(row) : { ...EMPTY_STREAK };
  }

  /** The row locked until the transaction ends (created first if missing). */
  async lock(tenantId: string, profileId: string): Promise<StreakState> {
    await this.db.client.$executeRaw`
      INSERT INTO progress (tenant_id, profile_id) VALUES (${tenantId}::uuid, ${profileId}::uuid)
      ON CONFLICT (profile_id) DO NOTHING`;
    const [row] = await this.db.client.$queryRaw<
      {
        current_streak: number;
        longest_streak: number;
        last_counted_day: Date | null;
        complete_days: number;
      }[]
    >`SELECT current_streak, longest_streak, last_counted_day, complete_days
        FROM progress WHERE profile_id = ${profileId}::uuid FOR UPDATE`;
    if (!row) throw new Error('progress row vanished under its lock');
    return {
      current: row.current_streak,
      longest: row.longest_streak,
      lastCountedDay: row.last_counted_day ? dateToDay(row.last_counted_day) : null,
      completeDays: row.complete_days,
    };
  }

  async save(tenantId: string, profileId: string, state: StreakState): Promise<void> {
    const data = {
      currentStreak: state.current,
      longestStreak: state.longest,
      lastCountedDay: state.lastCountedDay ? dayToDate(state.lastCountedDay) : null,
      completeDays: state.completeDays,
    };
    await this.db.client.progress.upsert({
      where: { profileId },
      update: data,
      create: { tenantId, profileId, ...data },
    });
  }

  private toState(row: {
    currentStreak: number;
    longestStreak: number;
    lastCountedDay: Date | null;
    completeDays: number;
  }): StreakState {
    return {
      current: row.currentStreak,
      longest: row.longestStreak,
      lastCountedDay: row.lastCountedDay ? dateToDay(row.lastCountedDay) : null,
      completeDays: row.completeDays,
    };
  }
}
