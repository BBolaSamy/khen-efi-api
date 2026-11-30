import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

/**
 * encouragement_op: every encouragement a servant sent, by op_id, with its first answer, so a
 * retry answers it without sending again or counting against the daily limit.
 */
@Injectable()
export class EncouragementOpRepository {
  constructor(private readonly db: Db) {}

  /** What the first request with this op_id answered, or null. */
  async answerOf(profileId: string, opId: string): Promise<unknown> {
    const row = await this.db.client.encouragementOp.findUnique({
      where: { profileId_opId: { profileId, opId } },
      select: { response: true },
    });
    return row?.response ?? null;
  }

  /** Keeps the answer; a concurrent twin of the same op_id keeps the first. */
  async record(tenantId: string, profileId: string, opId: string, response: object) {
    await this.db.client.encouragementOp.createMany({
      data: [{ tenantId, profileId, opId, response: response }],
      skipDuplicates: true,
    });
  }
}
