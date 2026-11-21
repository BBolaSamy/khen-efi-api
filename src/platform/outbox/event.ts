/**
 * A typed event. Each module declares its events in its own events.ts:
 *
 *   export const DayMarked = defineEvent<'day.marked', { profile_id: string; day: string }>('day.marked');
 *
 * Payloads carry ids and facts, never names, phones or personal writings.
 */
export interface EventType<TType extends string = string, TPayload = unknown> {
  readonly type: TType;
  /** Never set at runtime; carries the payload type for the compiler. */
  readonly payload?: TPayload;
}

export type PayloadOf<E> = E extends EventType<string, infer P> ? P : never;

export function defineEvent<TType extends string, TPayload>(
  type: TType,
): EventType<TType, TPayload> {
  return { type };
}

/** What a handler receives. */
export interface DeliveredEvent<TPayload> {
  id: bigint;
  type: string;
  tenantId: string | null;
  payload: TPayload;
  attempts: number;
  createdAt: Date;
}

export type EventHandler<TPayload> = (event: DeliveredEvent<TPayload>) => Promise<void>;
