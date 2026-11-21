import { defineEvent } from '../../platform/outbox/event';

/**
 * Events this module emits, with their payload types. Payloads carry ids and facts,
 * never personal content. Other modules subscribe through `Outbox.on` in their own code.
 */
export const ExampleGreeted = defineEvent<'example.greeted', { length: number }>('example.greeted');
