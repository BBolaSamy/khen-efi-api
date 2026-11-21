import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface ClaimCodeRow {
  id: string;
  tenantId: string;
  profileId: string;
  expiresAt: Date;
  usedAt: Date | null;
  usedBy: string | null;
  usedOpId: string | null;
}

/** claim_code: a credential table, read by the code's HMAC (no profile RLS). */
@Injectable()
export class ClaimCodeRepository {
  constructor(private readonly db: Db) {}

  async create(input: {
    tenantId: string;
    profileId: string;
    codeHash: string;
    createdBy: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.db.client.claimCode.create({ data: input });
  }

  async findByHash(codeHash: string): Promise<ClaimCodeRow | null> {
    return this.db.client.claimCode.findUnique({
      where: { codeHash },
      select: {
        id: true,
        tenantId: true,
        profileId: true,
        expiresAt: true,
        usedAt: true,
        usedBy: true,
        usedOpId: true,
      },
    });
  }

  /** Marks the code used. False when another claim used it first. */
  async use(id: string, accountId: string, opId: string, now: Date): Promise<boolean> {
    const { count } = await this.db.client.claimCode.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now, usedBy: accountId, usedOpId: opId },
    });
    return count === 1;
  }
}
