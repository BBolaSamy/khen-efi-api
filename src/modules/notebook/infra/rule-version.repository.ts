import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';
import { dateToDay, Day, dayToDate } from '../../../platform/time/day';
import type { RuleVersionData, Weekdays } from '../domain/rule';

export interface RuleVersionRecord extends RuleVersionData {
  setByAccountId: string | null;
}

/** rule_version: a profile's personal rules, one profile at a time under RLS. */
@Injectable()
export class RuleVersionRepository {
  constructor(private readonly db: Db) {}

  async list(profileId: string): Promise<RuleVersionRecord[]> {
    const rows = await this.db.client.ruleVersion.findMany({ where: { profileId } });
    return rows.map((r) => this.toRecord(r));
  }

  /** Every personal rule version of these profiles, by profile (the reminders job). */
  async listMany(profileIds: string[]): Promise<Map<string, RuleVersionRecord[]>> {
    const rows = await this.db.client.ruleVersion.findMany({
      where: { profileId: { in: profileIds } },
    });
    const byProfile = new Map<string, RuleVersionRecord[]>();
    for (const row of rows) {
      const list = byProfile.get(row.profileId) ?? [];
      list.push(this.toRecord(row));
      byProfile.set(row.profileId, list);
    }
    return byProfile;
  }

  async byId(id: string): Promise<RuleVersionRecord | null> {
    const row = await this.db.client.ruleVersion.findUnique({ where: { id } });
    return row ? this.toRecord(row) : null;
  }

  async create(input: {
    tenantId: string;
    profileId: string;
    effectiveDate: Day;
    weekdays: Weekdays;
    setByAccountId: string | null;
    opId?: string;
  }): Promise<RuleVersionRecord> {
    const row = await this.db.client.ruleVersion.create({
      data: {
        tenantId: input.tenantId,
        profileId: input.profileId,
        effectiveDate: dayToDate(input.effectiveDate),
        weekdays: input.weekdays as unknown as Prisma.InputJsonValue,
        setByKind: input.setByAccountId ? 'account' : 'program',
        setByAccountId: input.setByAccountId,
        opId: input.opId,
      },
    });
    return this.toRecord(row);
  }

  private toRecord(row: {
    id: string;
    effectiveDate: Date;
    weekdays: Prisma.JsonValue;
    setByAccountId: string | null;
    createdAt: Date;
  }): RuleVersionRecord {
    return {
      id: row.id,
      effectiveDate: dateToDay(row.effectiveDate),
      weekdays: row.weekdays as unknown as Weekdays,
      createdAt: row.createdAt,
      setByAccountId: row.setByAccountId,
    };
  }

  async opIdUsed(profileId: string, opId: string): Promise<boolean> {
    return (await this.db.client.ruleVersion.count({ where: { profileId, opId } })) > 0;
  }

  /** Day logs point to their rule version: the days go first (S-075). */
  async eraseAll(profileId: string): Promise<number> {
    return (await this.db.client.ruleVersion.deleteMany({ where: { profileId } })).count;
  }
}
