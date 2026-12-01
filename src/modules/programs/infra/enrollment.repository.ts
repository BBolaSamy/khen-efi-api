import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface EnrollmentRecord {
  profileId: string;
  programVersionId: string;
  programId: string;
  stage: string;
  level: number;
  part: number;
  levelSince: Date;
}

/** enrollment: personal data under row-level security. */
@Injectable()
export class EnrollmentRepository {
  constructor(private readonly db: Db) {}

  /**
   * The latest enrollment of each profile that the current scope may read: one query with its
   * program (it is on every request's path, S-077).
   */
  async currentFor(profileIds: string[]): Promise<Map<string, EnrollmentRecord>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.$queryRaw<
      {
        profile_id: string;
        program_version_id: string;
        program_id: string;
        stage: string;
        level: number;
        part: number;
        level_since: Date;
      }[]
    >`
      SELECT DISTINCT ON (e.profile_id)
             e.profile_id, e.program_version_id, v.program_id, p.stage, e.level, e.part, e.level_since
        FROM enrollment e
        JOIN program_version v ON v.id = e.program_version_id
        JOIN program p ON p.id = v.program_id
       WHERE e.profile_id = ANY(${profileIds}::uuid[])
       ORDER BY e.profile_id, e.started_at DESC`;
    return new Map(
      rows.map((r) => [
        r.profile_id,
        {
          profileId: r.profile_id,
          programVersionId: r.program_version_id,
          programId: r.program_id,
          stage: r.stage,
          level: r.level,
          part: r.part,
          levelSince: r.level_since,
        },
      ]),
    );
  }

  async create(input: {
    tenantId: string;
    profileId: string;
    programVersionId: string;
    levelSince: Date;
    level?: number;
    part?: number;
  }): Promise<void> {
    await this.db.client.enrollment.create({ data: input });
  }

  /** Closes the profile's open enrollments (a move to another stage). */
  async closeOpen(profileId: string, at: Date): Promise<void> {
    await this.db.client.enrollment.updateMany({
      where: { profileId, endedAt: null },
      data: { endedAt: at },
    });
  }

  /** Moves the profile's current enrollment to a new level and part. */
  async updateCurrentLevel(
    profileId: string,
    level: number,
    part: number,
    levelSince: Date,
    levelOpId?: string,
  ): Promise<void> {
    const current = await this.db.client.enrollment.findFirst({
      where: { profileId },
      orderBy: { startedAt: 'desc' },
      select: { id: true },
    });
    if (!current) throw new Error('No enrollment to update');
    await this.db.client.enrollment.update({
      where: { id: current.id },
      data: { level, part, levelSince, ...(levelOpId && { levelOpId }) },
    });
  }

  /** Profile ids with an enrollment, in id order after `after` (system mode: one church). */
  async profileIdsAfter(after: string | null, limit: number): Promise<string[]> {
    const rows = await this.db.client.enrollment.findMany({
      where: after ? { profileId: { gt: after } } : {},
      distinct: ['profileId'],
      orderBy: { profileId: 'asc' },
      select: { profileId: true },
      take: limit,
    });
    return rows.map((r) => r.profileId);
  }

  /** When the profile's first enrollment started. */
  /** The dashboard (S-102): the church's profiles whose current enrollment is on this stage. */
  async profileIdsInStage(tenantId: string, stage: string): Promise<string[]> {
    const rows = await this.db.client.$queryRaw<{ profile_id: string }[]>`
      SELECT DISTINCT e.profile_id::text AS profile_id
        FROM enrollment e
        JOIN program_version v ON v.id = e.program_version_id
        JOIN program p ON p.id = v.program_id
       WHERE e.tenant_id = ${tenantId}::uuid AND e.ended_at IS NULL AND p.stage = ${stage}`;
    return rows.map((r) => r.profile_id);
  }

  /** The dashboard (S-101): profiles of a church per stage of their current enrollment. */
  async currentPerStage(tenantId: string): Promise<{ stage: string; profiles: number }[]> {
    return this.db.client.$queryRaw<{ stage: string; profiles: number }[]>`
      SELECT p.stage, count(DISTINCT e.profile_id)::int AS profiles
        FROM enrollment e
        JOIN program_version v ON v.id = e.program_version_id
        JOIN program p ON p.id = v.program_id
       WHERE e.tenant_id = ${tenantId}::uuid AND e.ended_at IS NULL
       GROUP BY p.stage
       ORDER BY p.stage`;
  }

  async firstStartedAt(profileId: string): Promise<Date | null> {
    const row = await this.db.client.enrollment.findFirst({
      where: { profileId },
      orderBy: { startedAt: 'asc' },
      select: { startedAt: true },
    });
    return row?.startedAt ?? null;
  }

  async levelOpIdUsed(profileId: string, levelOpId: string): Promise<boolean> {
    return (await this.db.client.enrollment.count({ where: { profileId, levelOpId } })) > 0;
  }
}
