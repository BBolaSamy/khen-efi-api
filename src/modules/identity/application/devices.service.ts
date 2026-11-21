import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { DeviceRecord, DeviceRepository } from '../infra/device.repository';
import { ProfileRepository } from '../infra/profile.repository';

/** The phones pushes go to. A notification for a profile reaches every linked account's devices. */
@Injectable()
export class DevicesService {
  constructor(
    private readonly devices: DeviceRepository,
    private readonly profiles: ProfileRepository,
  ) {}

  register(accountId: string, pushToken: string, platform: string): Promise<DeviceRecord> {
    return this.devices.register(accountId, pushToken, platform);
  }

  async remove(accountId: string, deviceId: string): Promise<void> {
    if (!(await this.devices.remove(accountId, deviceId))) {
      throw new CoreError('not_found', 'Unknown device');
    }
  }

  /** Push tokens of every account linked to the profile. */
  async tokensForProfile(profileId: string): Promise<string[]> {
    return this.devices.tokensOfAccounts(await this.profiles.accountIdsOf(profileId));
  }

  /** Forgets tokens FCM reported as no longer valid. */
  removeTokens(tokens: string[]): Promise<number> {
    return this.devices.removeTokens(tokens);
  }

  /** The profile owner's first name, for the start of a notification. */
  async firstName(profileId: string): Promise<string | null> {
    const name = await this.profiles.displayName(profileId);
    return name ? (name.trim().split(/\s+/)[0] ?? null) : null;
  }
}
