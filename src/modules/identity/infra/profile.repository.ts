import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { ProfileRole } from '../domain/profile';

export interface LinkedProfile {
  id: string;
  tenantId: string;
  displayName: string;
  role: ProfileRole;
}

/** profile and account_profile. */
@Injectable()
export class ProfileRepository {
  constructor(private readonly db: Db) {}

  /** The account's profiles: oldest link first, then by name. Visible through the account policy. */
  async listForAccount(accountId: string): Promise<LinkedProfile[]> {
    const rows = await this.db.client.accountProfile.findMany({
      where: { accountId },
      include: { profile: { select: { displayName: true, state: true } } },
      orderBy: [{ createdAt: 'asc' }, { profile: { displayName: 'asc' } }, { profileId: 'asc' }],
    });
    return rows
      .filter((r) => r.profile.state === 'active')
      .map((r) => ({
        id: r.profileId,
        tenantId: r.tenantId,
        displayName: r.profile.displayName,
        role: r.role as ProfileRole,
      }));
  }

  async findLink(
    accountId: string,
    profileId: string,
  ): Promise<{ tenantId: string; role: ProfileRole } | null> {
    const row = await this.db.client.accountProfile.findUnique({
      where: { accountId_profileId: { accountId, profileId } },
      include: { profile: { select: { state: true } } },
    });
    if (!row || row.profile.state !== 'active') return null;
    return { tenantId: row.tenantId, role: row.role as ProfileRole };
  }

  async profileExists(profileId: string): Promise<boolean> {
    return (await this.db.client.profile.count({ where: { id: profileId } })) > 0;
  }

  async ensureTenant(id: string, name: string): Promise<void> {
    await this.db.client.tenant.upsert({ where: { id }, update: {}, create: { id, name } });
  }

  async createLinked(input: {
    id: string;
    tenantId: string;
    accountId: string;
    displayName: string;
    role: ProfileRole;
    birthDate?: Date;
    gender?: string;
  }): Promise<void> {
    await this.db.client.profile.create({
      data: {
        id: input.id,
        tenantId: input.tenantId,
        displayName: input.displayName,
        birthDate: input.birthDate,
        gender: input.gender,
      },
    });
    await this.db.client.accountProfile.create({
      data: {
        accountId: input.accountId,
        profileId: input.id,
        tenantId: input.tenantId,
        role: input.role,
      },
    });
  }
}
