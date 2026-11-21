import { Injectable } from '@nestjs/common';
import { ClientApps } from '../../../platform/auth/client-apps';
import type { AdminAccess } from '../../../platform/auth/admin-access';
import { CoreError } from '../../../platform/errors/core-error';
import { logger } from '../../../platform/logging/logger';
import { AccountRepository } from '../infra/account.repository';
import { SessionRepository } from '../infra/session.repository';

/** Church Admin's client app: its users exist only once the sync has provisioned them. */
export const CHURCH_ADMIN_APP = 'church-admin';

/**
 * Church Admin users (design section 7): the account, its identity in Church Admin's Firebase
 * project and the "self" link to the user's person are made by the sync, before any sign-in.
 * Runs in system mode (the integration request).
 */
@Injectable()
export class ProvisioningService implements AdminAccess {
  constructor(
    private readonly clientApps: ClientApps,
    private readonly accounts: AccountRepository,
    private readonly sessions: SessionRepository,
  ) {}

  /** An approved user: active account, linked "self" to his person's profile. */
  async provision(input: {
    tenantId: string;
    uid: string;
    profileId: string;
    admin?: boolean;
  }): Promise<string> {
    const provider = await this.provider();
    const found = await this.accounts.findByIdentity(provider, input.uid);
    const accountId = found
      ? found.id
      : (await this.accounts.createWithIdentity(provider, input.uid)).id;
    if (found && !found.active) await this.accounts.setState(accountId, 'active');
    await this.accounts.linkSelfOnly(accountId, input.tenantId, input.profileId);
    await this.accounts.setAdmin(accountId, input.admin ?? false);
    return accountId;
  }

  /** A disabled or unapproved user: the account is disabled and every session ends. */
  async disable(uid: string, now = new Date()): Promise<void> {
    const found = await this.accounts.findByIdentity(await this.provider(), uid);
    if (!found) return;
    if (found.active) await this.accounts.setState(found.id, 'disabled');
    const revoked = await this.sessions.revokeAllOf(found.id, 'user_disabled', now);
    logger.info({ account_id: found.id, sessions: revoked }, 'church admin user disabled');
  }

  /** Church Admin Firebase uids of the users behind these profiles (system mode). */
  async churchAdminUids(profileIds: string[]): Promise<Map<string, string>> {
    return this.accounts.selfSubjects(profileIds, await this.provider());
  }

  /** ADMIN_ACCESS: the church of an account that holds the admin permission. */
  async adminChurch(accountId: string): Promise<string | null> {
    if (!(await this.accounts.isAdmin(accountId))) return null;
    return (await this.accounts.selfProfile(accountId))?.tenantId ?? null;
  }

  private async provider(): Promise<string> {
    const app = await this.clientApps.find(CHURCH_ADMIN_APP);
    if (!app) throw new CoreError('internal_error', 'Church Admin is not registered');
    return `firebase:${app.firebaseProjectId}`;
  }
}
