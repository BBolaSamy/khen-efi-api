import { Injectable } from '@nestjs/common';
import { SystemWork } from '../../../platform/database/system-work';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { ProfileUnlinked } from '../events';
import { AccountRepository } from '../infra/account.repository';
import { PersonRepository } from '../infra/person.repository';
import { ProfileFactsRepository } from '../infra/profile-facts.repository';
import { ProfileRepository } from '../infra/profile.repository';
import { CORE_REF_PREFIX } from './link-review.service';
import { ProfilesService } from './profiles.service';

/** What the user types to confirm, as the app shows it. */
export const DELETE_ACCOUNT_CONFIRM = 'DELETE';

export interface AccountDeletion {
  /** Profiles written in the app that only this account opened: gone entirely. */
  profilesDeleted: number;
  /** Church Admin's people only this account opened: their data deleted, the person kept. */
  profilesEmptied: number;
  /** Profiles another account still opens: only this account's link removed. */
  profilesLeft: number;
}

/**
 * «احذف حسابي» (S-087, owner 30 November 2026; the App Store requires it): the account, its
 * sign-in identities, sessions, devices and requests are deleted. Each profile it opens:
 * - another account still opens it: only this link goes, the data stays for the other;
 * - written in the app (core:): deleted with all its data;
 * - a Church Admin person: emptied as "delete my data" does, and the person stays in the
 *   church's records (Church Admin is told he is no longer activated).
 * A Church Admin account is managed in Church Admin and cannot be deleted here.
 */
@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly accounts: AccountRepository,
    private readonly profiles: ProfilesService,
    private readonly profileRows: ProfileRepository,
    private readonly people: PersonRepository,
    private readonly outbox: Outbox,
    private readonly facts: ProfileFactsRepository,
  ) {}

  async deleteAccount(
    accountId: string,
    clientApp: string,
    confirm: string,
  ): Promise<AccountDeletion> {
    if (clientApp === 'church-admin') {
      throw new CoreError('forbidden', 'A Church Admin account is managed in Church Admin');
    }
    if (confirm.trim() !== DELETE_ACCOUNT_CONFIRM) {
      throw new CoreError('validation_failed', `Type ${DELETE_ACCOUNT_CONFIRM} to confirm`, {
        fields: [{ field: 'confirm', problems: [`confirm must be ${DELETE_ACCOUNT_CONFIRM}`] }],
      });
    }
    const result: AccountDeletion = { profilesDeleted: 0, profilesEmptied: 0, profilesLeft: 0 };
    const links = await this.uow.run({ accountId }, () => this.accounts.linksOf(accountId));
    for (const link of links) {
      await this.system.forTenantInRequest(link.tenantId, 'account.delete', async () => {
        if ((await this.accounts.linkCount(link.profileId)) > 1) {
          await this.accounts.removeLink(accountId, link.profileId);
          result.profilesLeft++;
          return;
        }
        await this.profiles.eraseModulesData(link.profileId);
        const personRef = (await this.people.editable(link.profileId))?.personRef ?? null;
        if (personRef === null || personRef.startsWith(CORE_REF_PREFIX)) {
          await this.profileRows.deleteProfile(link.profileId);
          result.profilesDeleted++;
        } else {
          await this.profileRows.unlinkAndClear(link.profileId);
          await this.facts.clear(link.profileId);
          await this.outbox.publish(ProfileUnlinked, {
            profile_id: link.profileId,
            reason: 'account_deleted',
          });
          result.profilesEmptied++;
        }
      });
    }
    await this.uow.run({ accountId }, () => this.accounts.deleteAccount(accountId));
    return result;
  }
}
