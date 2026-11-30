import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface AccountRecord {
  id: string;
  active: boolean;
}

/** account and account_identity. */
@Injectable()
export class AccountRepository {
  constructor(private readonly db: Db) {}

  async findByIdentity(provider: string, subject: string): Promise<AccountRecord | null> {
    const row = await this.db.client.accountIdentity.findUnique({
      where: { provider_subject: { provider, subject } },
      include: { account: { select: { id: true, state: true } } },
    });
    return row ? { id: row.account.id, active: row.account.state === 'active' } : null;
  }

  /**
   * Creates the account and its identity. A concurrent first sign-in makes this fail with a
   * unique violation, which aborts the transaction: the caller retries in a new unit of work.
   */
  async createWithIdentity(provider: string, subject: string): Promise<AccountRecord> {
    const account = await this.db.client.account.create({
      data: { identities: { create: { provider, subject } } },
    });
    return { id: account.id, active: true };
  }

  async setState(accountId: string, state: 'active' | 'disabled'): Promise<void> {
    await this.db.client.account.update({ where: { id: accountId }, data: { state } });
  }

  /** The account becomes "self" on this profile only, among the profiles of this church. */
  async linkSelfOnly(accountId: string, tenantId: string, profileId: string): Promise<void> {
    await this.db.client.accountProfile.deleteMany({
      where: { accountId, tenantId, role: 'self', profileId: { not: profileId } },
    });
    await this.db.client.accountProfile.upsert({
      where: { accountId_profileId: { accountId, profileId } },
      update: { role: 'self' },
      create: { accountId, profileId, tenantId, role: 'self' },
    });
  }

  async addLink(
    accountId: string,
    tenantId: string,
    profileId: string,
    role: 'self' | 'guardian',
  ): Promise<void> {
    await this.db.client.accountProfile.upsert({
      where: { accountId_profileId: { accountId, profileId } },
      update: {},
      create: { accountId, profileId, tenantId, role },
    });
  }

  /** Every profile the account opens, with its church (the account's own scope). */
  async linksOf(accountId: string): Promise<{ profileId: string; tenantId: string }[]> {
    return this.db.client.accountProfile.findMany({
      where: { accountId },
      select: { profileId: true, tenantId: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Deletes the account: its identities, sessions, devices and requests go with it. */
  async deleteAccount(accountId: string): Promise<boolean> {
    const { count } = await this.db.client.account.deleteMany({ where: { id: accountId } });
    return count === 1;
  }

  async removeLink(accountId: string, profileId: string): Promise<void> {
    await this.db.client.accountProfile.deleteMany({ where: { accountId, profileId } });
  }

  /** The profile this account opens as "self", in any church (Church Admin's servant). */
  async selfProfile(accountId: string): Promise<{ profileId: string; tenantId: string } | null> {
    const row = await this.db.client.accountProfile.findFirst({
      where: { accountId, role: 'self', profile: { state: 'active' } },
      orderBy: { createdAt: 'asc' },
      select: { profileId: true, tenantId: true },
    });
    return row;
  }

  /** Which of these profiles at least one account opens (system mode: one church). */
  async openedAmong(profileIds: string[]): Promise<Set<string>> {
    if (profileIds.length === 0) return new Set();
    const rows = await this.db.client.accountProfile.findMany({
      where: { profileId: { in: profileIds } },
      select: { profileId: true },
      distinct: ['profileId'],
    });
    return new Set(rows.map((r) => r.profileId));
  }

  /** How many accounts open the profile (visible in the profile's own scope). */
  async linkCount(profileId: string): Promise<number> {
    return this.db.client.accountProfile.count({ where: { profileId } });
  }

  /** For each profile, the uid of the account that opens it as "self" through this provider. */
  async selfSubjects(profileIds: string[], provider: string): Promise<Map<string, string>> {
    if (profileIds.length === 0) return new Map();
    const rows = await this.db.client.accountProfile.findMany({
      where: { profileId: { in: profileIds }, role: 'self', account: { state: 'active' } },
      select: {
        profileId: true,
        account: { select: { identities: { where: { provider }, select: { subject: true } } } },
      },
    });
    const out = new Map<string, string>();
    for (const r of rows) {
      const subject = r.account.identities[0]?.subject;
      if (subject) out.set(r.profileId, subject);
    }
    return out;
  }

  async setAdmin(accountId: string, admin: boolean): Promise<void> {
    await this.db.client.account.update({ where: { id: accountId }, data: { admin } });
  }

  async isAdmin(accountId: string): Promise<boolean> {
    const row = await this.db.client.account.findUnique({
      where: { id: accountId },
      select: { admin: true, state: true },
    });
    return row?.admin === true && row.state === 'active';
  }
}
