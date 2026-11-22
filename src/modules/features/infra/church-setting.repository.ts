import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';

/** The table `church_setting`, owned by features. Read in the church's scope. */
@Injectable()
export class ChurchSettingRepository {
  constructor(private readonly db: Db) {}

  async value(tenantId: string, key: string): Promise<unknown> {
    const row = await this.db.client.churchSetting.findUnique({
      where: { tenantId_key: { tenantId, key } },
    });
    return row?.value;
  }

  async save(
    tenantId: string,
    key: string,
    value: Prisma.InputJsonValue,
    accountId: string,
  ): Promise<void> {
    await this.db.client.churchSetting.upsert({
      where: { tenantId_key: { tenantId, key } },
      update: { value, updatedBy: accountId, updatedAt: new Date() },
      create: { tenantId, key, value, updatedBy: accountId },
    });
  }
}
