import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface AccountRecord {
  id: string;
  active: boolean;
}

/** account and account_identity. */
@Injectable()
export class AccountRepository {
  constructor(private readonly db: Db) {}

  async findByIdentity(provider: string, subject: string): Promise<AccountRecord | null> {
    const row = await this.db.client.accountIdentity.findUnique({
      where: { provider_subject: { provider, subject } },
      include: { account: { select: { id: true, state: true } } },
    });
    return row ? { id: row.account.id, active: row.account.state === 'active' } : null;
  }

  /**
   * Creates the account and its identity. A concurrent first sign-in makes this fail with a
   * unique violation, which aborts the transaction: the caller retries in a new unit of work.
   */
  async createWithIdentity(provider: string, subject: string): Promise<AccountRecord> {
    const account = await this.db.client.account.create({
      data: { identities: { create: { provider, subject } } },
    });
    return { id: account.id, active: true };
  }
}
