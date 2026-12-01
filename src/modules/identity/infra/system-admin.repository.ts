import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { SystemRole } from '../domain/system-admin';

export interface SystemAdminRow {
  accountId: string;
  email: string;
  passwordHash: string;
  role: SystemRole;
  active: boolean;
  failedAttempts: number;
  lockedUntil: Date | null;
  lastSignInAt: Date | null;
  createdAt: Date;
}

export interface InviteRow {
  id: string;
  email: string;
  role: SystemRole;
  createdBy: string | null;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

type AdminRecord = {
  accountId: string;
  email: string;
  passwordHash: string;
  role: string;
  failedAttempts: number;
  lockedUntil: Date | null;
  lastSignInAt: Date | null;
  createdAt: Date;
  account: { state: string };
};

function toRow(r: AdminRecord): SystemAdminRow {
  return {
    accountId: r.accountId,
    email: r.email,
    passwordHash: r.passwordHash,
    role: r.role as SystemRole,
    active: r.account.state === 'active',
    failedAttempts: r.failedAttempts,
    lockedUntil: r.lockedUntil,
    lastSignInAt: r.lastSignInAt,
    createdAt: r.createdAt,
  };
}

function toInvite<T extends { role: string }>(r: T): T & { role: SystemRole } {
  return { ...r, role: r.role as SystemRole };
}

const WITH_STATE = { account: { select: { state: true } } } as const;

/** system_admin and system_admin_invite (S-106), and the accounts behind them. No RLS: global. */
@Injectable()
export class SystemAdminRepository {
  constructor(private readonly db: Db) {}

  async findByEmail(email: string): Promise<SystemAdminRow | null> {
    const r = await this.db.client.systemAdmin.findUnique({
      where: { email },
      include: WITH_STATE,
    });
    return r ? toRow(r) : null;
  }

  async findByAccount(accountId: string): Promise<SystemAdminRow | null> {
    const r = await this.db.client.systemAdmin.findUnique({
      where: { accountId },
      include: WITH_STATE,
    });
    return r ? toRow(r) : null;
  }

  async list(): Promise<SystemAdminRow[]> {
    const rows = await this.db.client.systemAdmin.findMany({
      include: WITH_STATE,
      orderBy: [{ createdAt: 'asc' }, { email: 'asc' }],
    });
    return rows.map(toRow);
  }

  /** A new account and its admin row. */
  async create(input: {
    email: string;
    passwordHash: string;
    role: SystemRole;
    invitedBy: string | null;
  }): Promise<string> {
    const account = await this.db.client.account.create({ data: {} });
    await this.db.client.systemAdmin.create({
      data: {
        accountId: account.id,
        email: input.email,
        passwordHash: input.passwordHash,
        role: input.role,
        invitedBy: input.invitedBy,
      },
    });
    return account.id;
  }

  async setPassword(accountId: string, passwordHash: string): Promise<void> {
    await this.db.client.systemAdmin.update({
      where: { accountId },
      data: { passwordHash, failedAttempts: 0, lockedUntil: null },
    });
  }

  async recordFailure(accountId: string, failures: number, lockedUntil: Date | null) {
    await this.db.client.systemAdmin.update({
      where: { accountId },
      data: { failedAttempts: failures, lockedUntil },
    });
  }

  async recordSuccess(accountId: string, now: Date): Promise<void> {
    await this.db.client.systemAdmin.update({
      where: { accountId },
      data: { failedAttempts: 0, lockedUntil: null, lastSignInAt: now },
    });
  }

  async createInvite(input: {
    email: string;
    role: SystemRole;
    tokenHash: string;
    opId: string | null;
    createdBy: string | null;
    expiresAt: Date;
  }): Promise<InviteRow> {
    return toInvite(await this.db.client.systemAdminInvite.create({ data: input }));
  }

  /** Pending invites to this email end when a new one is made. */
  async revokePendingFor(email: string, now: Date): Promise<void> {
    await this.db.client.systemAdminInvite.updateMany({
      where: { email, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async findInviteByHash(tokenHash: string): Promise<InviteRow | null> {
    const r = await this.db.client.systemAdminInvite.findUnique({ where: { tokenHash } });
    return r ? toInvite(r) : null;
  }

  async inviteByOp(createdBy: string, opId: string): Promise<InviteRow | null> {
    const r = await this.db.client.systemAdminInvite.findUnique({
      where: { createdBy_opId: { createdBy, opId } },
    });
    return r ? toInvite(r) : null;
  }

  /** Marks the invite used; false when another request used it first. */
  async useInvite(id: string, now: Date): Promise<boolean> {
    const r = await this.db.client.systemAdminInvite.updateMany({
      where: { id, usedAt: null, revokedAt: null },
      data: { usedAt: now },
    });
    return r.count === 1;
  }

  async revokeInvite(id: string, now: Date): Promise<boolean> {
    const r = await this.db.client.systemAdminInvite.updateMany({
      where: { id, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    return r.count === 1;
  }

  async pendingInvites(now: Date): Promise<InviteRow[]> {
    const rows = await this.db.client.systemAdminInvite.findMany({
      where: { usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toInvite);
  }
}
