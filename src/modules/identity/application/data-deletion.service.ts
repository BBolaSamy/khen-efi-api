import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { ProfileRepository } from '../infra/profile.repository';
import { ProfilesService } from './profiles.service';

/**
 * Deleting a profile's data (design section 9, S-075): days, marks, rule versions, progress,
 * medals, sacrament dates, inbox and links. The profile synced from Church Admin stays,
 * unlinked and empty; access_log is kept. Runs in the profile's own request transaction, so
 * it happens all at once or not at all.
 */
@Injectable()
export class DataDeletionService {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly repo: ProfileRepository,
  ) {}

  async deleteData(profileId: string, confirm: string): Promise<Record<string, number>> {
    const firstName = await this.profiles.firstName(profileId);
    if (confirm.trim() !== firstName) {
      throw new CoreError('validation_failed', "Type the profile's first name to confirm", {
        fields: [{ field: 'confirm', problems: ["confirm must be the profile's first name"] }],
      });
    }
    const removed = await this.profiles.eraseModulesData(profileId);
    return { ...removed, ...(await this.repo.unlinkAndClear(profileId)) };
  }
}
