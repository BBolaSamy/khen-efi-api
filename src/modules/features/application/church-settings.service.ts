import { Injectable } from '@nestjs/common';
import type { ChurchSettingsReader } from '../../../platform/ports/church-settings';
import { SETTINGS, SettingKey, SettingValue } from '../domain/settings';
import { ChurchSettingRepository } from '../infra/church-setting.repository';

/** A church's general settings (design section 10). Provided to identity as CHURCH_SETTINGS. */
@Injectable()
export class ChurchSettingsService implements ChurchSettingsReader {
  constructor(private readonly repo: ChurchSettingRepository) {}

  async get<K extends SettingKey>(tenantId: string, key: K): Promise<SettingValue<K>> {
    const value = await this.repo.value(tenantId, key);
    return SETTINGS[key].check(value) ? value : SETTINGS[key].default;
  }

  /** Validated before it is written; false when the value does not fit the key's type. */
  async set(
    tenantId: string,
    key: SettingKey,
    value: unknown,
    accountId: string,
  ): Promise<boolean> {
    if (!SETTINGS[key].check(value)) return false;
    await this.repo.save(tenantId, key, value, accountId);
    return true;
  }
}
