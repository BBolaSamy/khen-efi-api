import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';
import type { Envelope } from '../domain/core-events';

export type DeliveryStatus = 'pending' | 'delivered' | 'failed' | 'skipped';

export interface DeliveryRow {
  id: string;
  tenantId: string;
  /** 'church_admin', or a client app's key (S-079). */
  target: string;
  type: string;
  envelope: Envelope;
  status: DeliveryStatus;
  attempts: number;
}

/** webhook_delivery and webhook_attempt (system mode). */
@Injectable()
export class WebhookRepository {
  constructor(private readonly db: Db) {}

  async create(
    tenantId: string,
    id: string,
    env: Envelope,
    status: DeliveryStatus,
    target = 'church_admin',
  ): Promise<void> {
    await this.db.client.webhookDelivery.create({
      data: {
        id,
        tenantId,
        target,
        type: env.type,
        envelope: env as unknown as Prisma.InputJsonValue,
        status,
      },
    });
  }

  async find(id: string): Promise<DeliveryRow | null> {
    const r = await this.db.client.webhookDelivery.findUnique({ where: { id } });
    return (
      r && { ...r, envelope: r.envelope as unknown as Envelope, status: r.status as DeliveryStatus }
    );
  }

  async attempt(
    delivery: DeliveryRow,
    result: { httpStatus: number | null; error: string | null; durationMs: number },
    status: DeliveryStatus,
    now: Date,
  ): Promise<void> {
    await this.db.client.webhookAttempt.create({
      data: { deliveryId: delivery.id, tenantId: delivery.tenantId, ...result },
    });
    await this.db.client.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        attempts: { increment: 1 },
        status,
        ...(status === 'delivered' && { deliveredAt: now }),
      },
    });
  }

  /** Whether a push with this code was recorded for this cohort since `since`. */
  async recentPush(code: string, cohortId: string, since: Date): Promise<boolean> {
    const rows = await this.db.client.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM webhook_delivery
       WHERE type = 'push.send' AND created_at >= ${since}
         AND envelope -> 'data' ->> 'code' = ${code}
         AND envelope -> 'data' -> 'params' ->> 'cohort_id' = ${cohortId}`;
    return Number(rows[0]?.n ?? 0) > 0;
  }
}
