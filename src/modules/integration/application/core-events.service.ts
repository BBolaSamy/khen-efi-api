import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AdminWork } from '../../../platform/auth/admin-work';
import { ClientApps } from '../../../platform/auth/client-apps';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { logger } from '../../../platform/logging/logger';
import { captureError } from '../../../platform/logging/sentry';
import { defineEvent } from '../../../platform/outbox/event';
import { Outbox } from '../../../platform/outbox/outbox';
import { isLastAttempt, retryDelaySeconds } from '../../../platform/outbox/backoff';
import { envelope, sign } from '../domain/core-events';
import { DeliveryRow, DeliveryStatus, WebhookRepository } from '../infra/webhook.repository';

/** Internal: deliver one recorded message. Ids only. */
const DeliverToChurchAdmin = defineEvent<'church_admin.deliver', { delivery_id: string }>(
  'church_admin.deliver',
);

const TIMEOUT_MS = 10_000;

export interface AttemptResult {
  httpStatus: number | null;
  error: string | null;
  durationMs: number;
}

/**
 * The one door from the Core to Church Admin (design section 12): every message is recorded
 * in webhook_delivery, signed, and posted to the coreEvents function from the outbox. Each
 * attempt is recorded; a failure schedules the next one with backoff; a 2xx ends it.
 */
@Injectable()
export class CoreEventsService implements OnModuleInit {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly outbox: Outbox,
    private readonly deliveries: WebhookRepository,
    private readonly clientApps: ClientApps,
    private readonly admin: AdminWork,
  ) {}

  onModuleInit(): void {
    this.outbox.on(DeliverToChurchAdmin, 'integration.deliver', async ({ payload }) => {
      const delivery = await this.deliveries.find(payload.delivery_id);
      if (delivery?.status === 'pending') await this.attemptAndSchedule(delivery);
    });
  }

  /**
   * Records a message and queues it, in the caller's unit of work (tenant scope or system).
   * Without a configured URL it is recorded as skipped and nothing else happens.
   */
  async send(
    tenantId: string,
    type: string,
    data: Record<string, unknown>,
    now = new Date(),
    target = 'church_admin',
  ) {
    const id = randomUUID();
    const status: DeliveryStatus = (await this.endpoint(target)) ? 'pending' : 'skipped';
    await this.deliveries.create(tenantId, id, envelope(id, type, data, now), status, target);
    if (status === 'pending') await this.outbox.publish(DeliverToChurchAdmin, { delivery_id: id });
    return { id, status };
  }

  /** The dashboard's ping (S-100): a system admin's chosen church (S-106), with its result. */
  pingAsAdmin(accountId: string, church?: string, now = new Date()) {
    return this.admin.run(
      accountId,
      'admin.church-admin-ping',
      (tenantId) => this.ping(tenantId, now),
      church,
    );
  }

  /** A `ping`, delivered at once (not through the outbox), with its result. */
  async ping(tenantId: string, now = new Date()) {
    const { id, status } = await this.send(tenantId, 'ping', {}, now);
    if (status === 'skipped') return { status, httpStatus: null, error: 'no URL configured' };
    const delivery = (await this.deliveries.find(id))!;
    const result = await this.post(delivery, now);
    const final = this.ok(result) ? 'delivered' : 'failed';
    await this.deliveries.attempt(delivery, result, final, now);
    return { status: final, httpStatus: result.httpStatus, error: result.error };
  }

  private async attemptAndSchedule(delivery: DeliveryRow, now = new Date()): Promise<void> {
    const result = await this.post(delivery, now);
    const attempts = delivery.attempts + 1;
    const status: DeliveryStatus = this.ok(result)
      ? 'delivered'
      : isLastAttempt(attempts)
        ? 'failed'
        : 'pending';
    await this.deliveries.attempt(delivery, result, status, now);
    if (status === 'pending') {
      const notBefore = new Date(now.getTime() + retryDelaySeconds(attempts) * 1000);
      await this.outbox.publish(DeliverToChurchAdmin, { delivery_id: delivery.id }, { notBefore });
    } else if (status === 'failed') {
      logger.error({ delivery_id: delivery.id, type: delivery.type }, 'church admin event failed');
      captureError(
        new Error(`church admin event ${delivery.type} failed after ${attempts} attempts`),
        {
          job: 'church-admin-events',
        },
      );
    }
  }

  /** Where a target receives its messages, and the secret that signs them; null: nowhere. */
  private async endpoint(target: string): Promise<{ url: string; secret: string } | null> {
    if (target === 'church_admin') {
      const { churchAdminEventsUrl: url, churchAdminEventsSecret: secret } = this.config;
      return url && secret ? { url, secret } : null;
    }
    const app = await this.clientApps.webhookOf(target);
    return app && { url: app.url, secret: app.secret };
  }

  private async post(delivery: DeliveryRow, now: Date): Promise<AttemptResult> {
    const body = JSON.stringify(delivery.envelope);
    const timestamp = Math.floor(now.getTime() / 1000);
    const started = Date.now();
    const endpoint = await this.endpoint(delivery.target);
    if (!endpoint) return { httpStatus: null, error: 'no URL configured', durationMs: 0 };
    try {
      const res = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Core-Event-Id': delivery.envelope.id,
          'X-Core-Timestamp': String(timestamp),
          'X-Core-Signature': sign(body, timestamp, endpoint.secret),
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { httpStatus: res.status, error: null, durationMs: Date.now() - started };
    } catch (error) {
      return { httpStatus: null, error: (error as Error).name, durationMs: Date.now() - started };
    }
  }

  private ok(result: AttemptResult): boolean {
    return result.httpStatus !== null && result.httpStatus >= 200 && result.httpStatus < 300;
  }
}
