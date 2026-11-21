import { Injectable } from '@nestjs/common';
import { Db } from '../database/db';

/**
 * A church's general settings (design section 10): each key is typed here, with its default
 * and its check. A key with no row has its default. Read in the church's scope; written by
 * the admin routes (system mode).
 */
export const SETTINGS = {
  /**
   * The lowest study year whose child may have his own account ("self"); below it a child is
   * linked only through a guardian. Default 6: sixth primary.
   */
  min_independent_study_year: {
    default: 6,
    check: (v: unknown): v is number =>
      Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 18,
    rule: 'an integer from 1 to 18',
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K]['default'];

export function isSettingKey(key: string): key is SettingKey {
  return key in SETTINGS;
}

@Injectable()
export class ChurchSettings {
  constructor(private readonly db: Db) {}

  async get<K extends SettingKey>(tenantId: string, key: K): Promise<SettingValue<K>> {
    const row = await this.db.client.churchSetting.findUnique({
      where: { tenantId_key: { tenantId, key } },
    });
    const value = row?.value;
    return SETTINGS[key].check(value) ? (value as SettingValue<K>) : SETTINGS[key].default;
  }

  /** Validated before it is written; false when the value does not fit the key's type. */
  async set(
    tenantId: string,
    key: SettingKey,
    value: unknown,
    accountId: string,
  ): Promise<boolean> {
    if (!SETTINGS[key].check(value)) return false;
    await this.db.client.churchSetting.upsert({
      where: { tenantId_key: { tenantId, key } },
      update: {
        value: value,
        updatedBy: accountId,
        updatedAt: new Date(),
      },
      create: { tenantId, key, value: value, updatedBy: accountId },
    });
    return true;
  }
}
