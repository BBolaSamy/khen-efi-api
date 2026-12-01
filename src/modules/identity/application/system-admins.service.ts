import { Inject, Injectable } from '@nestjs/common';
import type { AdminAccess } from '../../../platform/auth/admin-access';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { logger } from '../../../platform/logging/logger';
import { RateLimiter } from '../../../platform/rate-limit/rate-limiter';
import {
  BOOTSTRAP_INVITE_HOURS,
  DECOY_HASH,
  hashInviteToken,
  hashPassword,
  INVITE_DAYS,
  isEmail,
  isValidPassword,
  newInviteToken,
  normalizeEmail,
  PASSWORD_MAX,
  PASSWORD_MIN,
  signInLockSeconds,
  SystemRole,
  verifyPassword,
} from '../domain/system-admin';
import { AccountRepository } from '../infra/account.repository';
import { SessionRepository } from '../infra/session.repository';
import { InviteRow, SystemAdminRepository, SystemAdminRow } from '../infra/system-admin.repository';
import { SessionService, SessionTokens } from './session.service';

export type { SystemAdminRow } from '../infra/system-admin.repository';

/** The dashboard's client app: its sessions carry the admin scope. */
export const DASHBOARD_APP = 'core-admin';

const MINUTE = 60_000;
const WRONG = 'Wrong email or password';

export interface IssuedInvite {
  id: string;
  email: string;
  role: SystemRole;
  /** Shown once, to whoever made the invite; only its hash is kept. */
  token: string;
  expiresAt: Date;
}

/**
 * The dashboard's own users (S-106, owner 1 Dec 2026): system admins with an email and a
 * password on this server, apart from Church Admin and Firebase. Each is an account whose
 * sessions belong to core-admin. An owner invites and disables; the first owner is invited by
 * the server command (`node dist/main.js system-admin invite --owner <email>`).
 */
@Injectable()
export class SystemAdminsService implements AdminAccess {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: SystemAdminRepository,
    private readonly accounts: AccountRepository,
    private readonly sessionsRepo: SessionRepository,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** ADMIN_ACCESS: the role of an active system admin; inside the caller's unit of work. */
  async systemAdmin(accountId: string): Promise<{ role: SystemRole } | null> {
    const row = await this.repo.findByAccount(accountId);
    return row?.active ? { role: row.role } : null;
  }

  async signIn(email: string, password: string, ip: string, now = new Date()) {
    const address = normalizeEmail(email);
    const limits = this.config.rateLimits;
    this.limiter.consume(`admin-sign-in:ip:${ip}`, limits.admin_sign_in_per_ip_per_minute, MINUTE);
    this.limiter.consume(
      `admin-sign-in:email:${address}`,
      limits.admin_sign_in_per_email_per_minute,
      MINUTE,
    );
    const row = await this.uow.run({}, () => this.repo.findByEmail(address));
    if (row?.lockedUntil && row.lockedUntil > now) {
      const wait = Math.ceil((row.lockedUntil.getTime() - now.getTime()) / 1000);
      throw new CoreError('rate_limited', 'Too many wrong passwords: wait, then try again', {
        retry_after_seconds: wait,
      });
    }
    const ok = await verifyPassword(password, row?.passwordHash ?? DECOY_HASH);
    if (!row || !ok) {
      if (row) {
        const failures = row.failedAttempts + 1;
        const lock = signInLockSeconds(failures);
        await this.uow.run({}, () =>
          this.repo.recordFailure(
            row.accountId,
            failures,
            lock ? new Date(now.getTime() + lock * 1000) : null,
          ),
        );
        if (lock) logger.warn({ account_id: row.accountId, failures }, 'system admin locked');
      }
      throw new CoreError('unauthenticated', WRONG);
    }
    if (!row.active) throw new CoreError('unauthenticated', 'This account is disabled');
    return this.uow.run({ accountId: row.accountId }, async () => {
      await this.repo.recordSuccess(row.accountId, now);
      return this.sessions.issue(row.accountId, DASHBOARD_APP, now);
    });
  }

  /**
   * An invite to the dashboard. `createdBy` null is the server command (the first owner, 24
   * hours); otherwise an owner (7 days). A new invite ends the pending ones to that email. To an
   * existing admin, it lets him set a new password.
   */
  async createInvite(
    createdBy: string | null,
    email: string,
    role: SystemRole,
    now = new Date(),
    opId: string | null = null,
  ): Promise<IssuedInvite> {
    const address = normalizeEmail(email);
    if (!isEmail(address)) throw this.invalid('email', 'must be an email address');
    const token = newInviteToken();
    const hours = createdBy === null ? BOOTSTRAP_INVITE_HOURS : INVITE_DAYS * 24;
    const invite = await this.uow.run({}, async () => {
      if (createdBy && opId && (await this.repo.inviteByOp(createdBy, opId)))
        throw new CoreError('conflict', 'This op_id already made an invite');
      await this.repo.revokePendingFor(address, now);
      return this.repo.createInvite({
        email: address,
        role,
        tokenHash: hashInviteToken(token),
        opId,
        createdBy,
        expiresAt: new Date(now.getTime() + hours * 3600_000),
      });
    });
    return {
      id: invite.id,
      email: invite.email,
      role: invite.role,
      token,
      expiresAt: invite.expiresAt,
    };
  }

  /** An owner invites someone; an admin may not. */
  async invite(accountId: string, input: { email: string; role?: SystemRole; opId: string }) {
    await this.requireOwner(accountId);
    return this.createInvite(accountId, input.email, input.role ?? 'admin', new Date(), input.opId);
  }

  /** The invited person sets a password: a new admin, or a new password for an existing one. */
  async acceptInvite(token: string, password: string, now = new Date()): Promise<SessionTokens> {
    if (!isValidPassword(password))
      throw this.invalid('password', `must be ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
    const passwordHash = await hashPassword(password);
    const accountId = await this.uow.run({}, async () => {
      const invite = await this.repo.findInviteByHash(hashInviteToken(token));
      if (!invite || !this.usable(invite, now) || !(await this.repo.useInvite(invite.id, now)))
        throw new CoreError('unauthenticated', 'This invite is not valid: ask for a new one');
      const existing = await this.repo.findByEmail(invite.email);
      if (existing) {
        await this.repo.setPassword(existing.accountId, passwordHash);
        return existing.active ? existing.accountId : null;
      }
      return this.repo.create({
        email: invite.email,
        passwordHash,
        role: invite.role,
        invitedBy: invite.createdBy,
      });
    });
    if (!accountId) throw new CoreError('unauthenticated', 'This account is disabled');
    return this.uow.run({ accountId }, async () => {
      await this.repo.recordSuccess(accountId, now);
      return this.sessions.issue(accountId, DASHBOARD_APP, now);
    });
  }

  async me(accountId: string) {
    const row = await this.requireAdmin(accountId);
    return { accountId: row.accountId, email: row.email, role: row.role };
  }

  /** Every admin; the pending invites for an owner. Never a password or a token. */
  async list(accountId: string, now = new Date()) {
    const me = await this.requireAdmin(accountId);
    return this.uow.run({}, async () => ({
      admins: await this.repo.list(),
      invites: me.role === 'owner' ? await this.repo.pendingInvites(now) : [],
    }));
  }

  /** An owner disables or enables another admin; disabling ends his sessions. */
  async setState(
    accountId: string,
    target: string,
    state: 'active' | 'disabled',
    now = new Date(),
  ) {
    await this.requireOwner(accountId);
    if (target === accountId) throw this.invalid('account_id', 'cannot be your own account');
    return this.uow.run({}, async () => {
      const row = await this.repo.findByAccount(target);
      if (!row) throw new CoreError('not_found', 'Unknown admin');
      await this.accounts.setState(target, state);
      if (state === 'disabled') await this.sessionsRepo.revokeAllOf(target, 'admin_disabled', now);
      return { ...row, active: state === 'active' };
    });
  }

  async revokeInvite(accountId: string, inviteId: string, now = new Date()): Promise<void> {
    await this.requireOwner(accountId);
    const done = await this.uow.run({}, () => this.repo.revokeInvite(inviteId, now));
    if (!done) throw new CoreError('not_found', 'No pending invite with this id');
  }

  /** A new password ends every session of the account and opens a new one. */
  async changePassword(accountId: string, current: string, next: string, now = new Date()) {
    const row = await this.requireAdmin(accountId);
    if (!isValidPassword(next))
      throw this.invalid('new_password', `must be ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
    if (!(await verifyPassword(current, row.passwordHash)))
      throw this.invalid('current_password', 'is not your password');
    const passwordHash = await hashPassword(next);
    return this.uow.run({ accountId }, async () => {
      await this.repo.setPassword(accountId, passwordHash);
      await this.sessionsRepo.revokeAllOf(accountId, 'password_changed', now);
      return this.sessions.issue(accountId, DASHBOARD_APP, now);
    });
  }

  private usable(invite: InviteRow, now: Date): boolean {
    return !invite.usedAt && !invite.revokedAt && invite.expiresAt > now;
  }

  private async requireAdmin(accountId: string): Promise<SystemAdminRow> {
    const row = await this.uow.run({ accountId }, () => this.repo.findByAccount(accountId));
    if (!row?.active) throw new CoreError('forbidden', 'Only a system admin of the dashboard');
    return row;
  }

  private async requireOwner(accountId: string): Promise<SystemAdminRow> {
    const row = await this.requireAdmin(accountId);
    if (row.role !== 'owner') throw new CoreError('forbidden', 'Only an owner manages admins');
    return row;
  }

  private invalid(field: string, problem: string): CoreError {
    return new CoreError('validation_failed', `${field} ${problem}`, {
      fields: [{ field, problems: [problem] }],
    });
  }
}
