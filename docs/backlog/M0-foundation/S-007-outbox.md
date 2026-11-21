# S-007 Outbox table and worker

| | |
| --- | --- |
| Milestone | M0-foundation |
| Module | platform |
| Depends on | S-004 |
| Design | section 5 (after the commit), section 17 (reliability) |

**As a module, I publish an event in the same transaction as my data, and it is delivered even if the service restarts.**

## Backend
- [ ] Table `outbox` and a `publish(event)` function that only works inside the current transaction.
- [ ] Test: an event is stored when the transaction commits and is absent when it rolls back.
- [ ] A worker every 5 seconds takes pending events with `FOR UPDATE SKIP LOCKED` and calls the handlers registered for that event type.
- [ ] A failing handler is retried with backoff and does not block other events; after the last attempt the event is marked failed and logged.
- [ ] Handlers are registered by modules in their own code; `platform` knows no module.
- [ ] Event types and payloads are typed in each module's `events.ts`.
- [ ] A metric or log line reports the age of the oldest pending event.
## App
- None.
