import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { ProfileRole } from '../domain/profile';

export interface LinkedProfile {
  id: string;
  tenantId: string;
  displayName: string;
  role: ProfileRole;
  pinProtected: boolean;
}

export interface PinState {
  pinHash: string | null;
  failures: number;
  lockedUntil: Date | null;
}

/** profile and account_profile. */
@Injectable()
export class ProfileRepository {
  constructor(private readonly db: Db) {}

  /** The account's profiles: oldest link first, then by name. Visible through the account policy. */
  async listForAccount(accountId: string): Promise<LinkedProfile[]> {
    const rows = await this.db.client.accountProfile.findMany({
      where: { accountId },
      include: { profile: { select: { displayName: true, state: true, pinHash: true } } },
      orderBy: [{ createdAt: 'asc' }, { profile: { displayName: 'asc' } }, { profileId: 'asc' }],
    });
    return rows
      .filter((r) => r.profile.state === 'active')
      .map((r) => ({
        id: r.profileId,
        tenantId: r.tenantId,
        displayName: r.profile.displayName,
        role: r.role as ProfileRole,
        pinProtected: r.profile.pinHash !== null,
      }));
  }

  /** The account's link to the profile, in one query (every profile request, S-077). */
  async findLink(
    accountId: string,
    profileId: string,
  ): Promise<{ tenantId: string; role: ProfileRole; pinProtected: boolean } | null> {
    const [row] = await this.db.client.$queryRaw<
      { tenant_id: string; role: string; pin_protected: boolean }[]
    >`
      SELECT ap.tenant_id, ap.role, (p.pin_hash IS NOT NULL) AS pin_protected
        FROM account_profile ap
        JOIN profile p ON p.id = ap.profile_id
       WHERE ap.account_id = ${accountId}::uuid AND ap.profile_id = ${profileId}::uuid
         AND p.state = 'active'`;
    return row
      ? { tenantId: row.tenant_id, role: row.role as ProfileRole, pinProtected: row.pin_protected }
      : null;
  }

  async pinState(profileId: string): Promise<PinState> {
    const row = await this.db.client.profile.findUniqueOrThrow({
      where: { id: profileId },
      select: { pinHash: true, pinFailures: true, pinLockedUntil: true },
    });
    return { pinHash: row.pinHash, failures: row.pinFailures, lockedUntil: row.pinLockedUntil };
  }

  /** Sets (or removes with null) the PIN hash and forgets earlier wrong tries. */
  async setPin(profileId: string, pinHash: string | null): Promise<void> {
    await this.db.client.profile.update({
      where: { id: profileId },
      data: { pinHash, pinFailures: 0, pinLockedUntil: null },
    });
  }

  async recordPinTry(profileId: string, failures: number, lockedUntil: Date | null): Promise<void> {
    await this.db.client.profile.update({
      where: { id: profileId },
      data: { pinFailures: failures, pinLockedUntil: lockedUntil },
    });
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

  /** Accounts linked to the profile (system mode, or the profile's own scope). */
  async accountIdsOf(profileId: string): Promise<string[]> {
    const rows = await this.db.client.accountProfile.findMany({
      where: { profileId },
      select: { accountId: true },
    });
    return rows.map((r) => r.accountId);
  }

  /** The first name of the profile's owner, for the start of a notification. */
  async displayName(profileId: string): Promise<string | null> {
    const row = await this.db.client.profile.findUnique({
      where: { id: profileId },
      select: { displayName: true },
    });
    return row?.displayName ?? null;
  }

  /** S-075: the profile stays, empty and unlinked; its PIN and claim codes go. */
  /** Deletes a profile written in the app (core:) with everything that hangs on it (S-087). */
  async deleteProfile(profileId: string): Promise<void> {
    await this.db.client.profile.deleteMany({ where: { id: profileId } });
  }

  async unlinkAndClear(profileId: string): Promise<{ links: number; edit_requests: number }> {
    await this.db.client.profile.update({
      where: { id: profileId },
      data: { pinHash: null, pinFailures: 0, pinLockedUntil: null },
    });
    await this.db.client.claimCode.deleteMany({ where: { profileId } });
    const edits = await this.db.client.editRequest.deleteMany({ where: { profileId } });
    const { count } = await this.db.client.accountProfile.deleteMany({ where: { profileId } });
    return { links: count, edit_requests: edits.count };
  }
}
