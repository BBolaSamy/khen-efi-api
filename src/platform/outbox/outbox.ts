import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestContext } from '../context/request-context';
import { Db } from '../database/db';
import { EventHandler, EventType } from './event';

interface Registration {
  name: string;
  handler: EventHandler<unknown>;
}

/**
 * Publishing and subscribing. `publish` only works inside the current unit of work, so an
 * event is stored if and only if the data it describes is committed.
 */
@Injectable()
export class Outbox {
  private readonly handlers = new Map<string, Registration[]>();

  constructor(private readonly db: Db) {}

  /**
   * `notBefore` delays delivery (a handler that schedules its own retry, S-059); by default
   * the event is due at once.
   */
  async publish<TType extends string, TPayload>(
    event: EventType<TType, TPayload>,
    payload: TPayload,
    options: { notBefore?: Date } = {},
  ): Promise<void> {
    const tx = this.db.client; // throws outside a unit of work
    await tx.outbox.create({
      data: {
        type: event.type,
        payload: payload as Prisma.InputJsonValue,
        tenantId: RequestContext.current()?.scope?.tenantId ?? null,
        ...(options.notBefore && { nextAttemptAt: options.notBefore }),
      },
    });
  }

  /**
   * Modules register handlers in their own code (onModuleInit). Several handlers may listen
   * to one type. A failed handler retries the whole event, so handlers must be idempotent.
   */
  on<TType extends string, TPayload>(
    event: EventType<TType, TPayload>,
    name: string,
    handler: EventHandler<TPayload>,
  ): void {
    const list = this.handlers.get(event.type) ?? [];
    if (list.some((r) => r.name === name)) {
      throw new Error(`Handler "${name}" is already registered for ${event.type}`);
    }
    list.push({ name, handler: handler as EventHandler<unknown> });
    this.handlers.set(event.type, list);
  }

  /** @internal Used by the worker. */
  handlersFor(type: string): readonly Registration[] {
    return this.handlers.get(type) ?? [];
  }
}
