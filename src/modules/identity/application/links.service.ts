import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { AccountRepository } from '../infra/account.repository';

/** The accounts that open a profile (design section 7, cases table). */
@Injectable()
export class LinksService {
  constructor(private readonly accounts: AccountRepository) {}

  /**
   * A guardian removes his own link. The last link cannot be removed this way: the profile
   * would be left with nobody to open it. Runs in the profile's request scope.
   */
  async removeOwn(callerAccountId: string, profileId: string, accountId: string): Promise<void> {
    if (accountId !== callerAccountId) {
      throw new CoreError('forbidden', 'You may remove only your own link');
    }
    if ((await this.accounts.linkCount(profileId)) <= 1) {
      throw new CoreError('conflict', 'The last link of a profile cannot be removed');
    }
    await this.accounts.removeLink(accountId, profileId);
  }
}
