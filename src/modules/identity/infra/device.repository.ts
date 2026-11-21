import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface DeviceRecord {
  id: string;
  platform: 'android' | 'ios';
  pushToken: string;
}

/** device: an account's phones. No personal data, no profile RLS. */
@Injectable()
export class DeviceRepository {
  constructor(private readonly db: Db) {}

  /** Registers a token for the account; a token moving to another account follows it. */
  async register(accountId: string, pushToken: string, platform: string): Promise<DeviceRecord> {
    const row = await this.db.client.device.upsert({
      where: { pushToken },
      update: { accountId, platform, lastSeen: new Date() },
      create: { accountId, pushToken, platform },
    });
    return {
      id: row.id,
      platform: row.platform as DeviceRecord['platform'],
      pushToken: row.pushToken,
    };
  }

  /** Removes one of the account's devices; false when it is not theirs. */
  async remove(accountId: string, deviceId: string): Promise<boolean> {
    const { count } = await this.db.client.device.deleteMany({
      where: { id: deviceId, accountId },
    });
    return count === 1;
  }

  /** Every device of the accounts in the list. */
  async tokensOfAccounts(accountIds: string[]): Promise<string[]> {
    if (accountIds.length === 0) return [];
    const rows = await this.db.client.device.findMany({
      where: { accountId: { in: accountIds } },
      select: { pushToken: true },
    });
    return rows.map((r) => r.pushToken);
  }

  async removeTokens(tokens: string[]): Promise<number> {
    if (tokens.length === 0) return 0;
    const { count } = await this.db.client.device.deleteMany({
      where: { pushToken: { in: tokens } },
    });
    return count;
  }
}
