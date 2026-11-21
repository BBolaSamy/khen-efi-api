# How to add a module

A module is one folder under `src/modules/` with the shape of `src/modules/example`.
Add one only when the design (section 5) names it; a new module needs the owner's approval.

1. **Copy the template.** `cp -R src/modules/example src/modules/<name>` and rename the files
   and classes (`ExampleService` becomes `<Name>Service`). Delete the example endpoint.
2. **Declare its dependencies.** Add `"<name>": [...]` to `boundaries.config.json`, copying
   the "Depends on" column of section 5. No cycles; `platform` never appears there.
3. **Keep the layers.**
   - `api/`: controllers and DTOs with `@nestjs/swagger` decorators. No logic, no repository.
   - `application/`: the one exported `<Name>Service`. It opens transactions and calls
     repositories, other modules' services and domain functions.
   - `domain/`: pure functions and types with unit tests. No NestJS, no Prisma, no I/O.
   - `infra/`: repositories for this module's own tables only.
   - `events.ts`: the events the module emits and their payload types.
   - `index.ts`: the only file other modules may import. Export the module class, the
     service and the event types; nothing from `infra/`.
4. **Register it** in `src/app.module.ts`, importing from `./modules/<name>`.
5. **Use another module** by importing its service from `../../<other>` (its `index.ts`) and
   injecting it. Never read its tables.
6. **Emit an event** when the effect can wait a few seconds (medals, summaries, push):
   declare it in `events.ts` with `defineEvent<'day.marked', { profile_id: string }>('day.marked')`
   and call `outbox.publish(DayMarked, payload)` inside the service's unit of work. It is
   stored only if the transaction commits. Payloads carry ids, never names or writings.
7. **Listen to an event** in your module's `onModuleInit`: `outbox.on(DayMarked, 'progress.medals', handler)`.
   The handler runs in system mode for the event's tenant, in its own transaction, and is
   retried with backoff on failure, so it must be idempotent.
8. **Check.** `npm run check:boundaries && npm run lint && npm test`.

The boundary check fails on: a deep import into another module, a dependency not in the
allowed list, `platform` importing a module, `domain/` importing NestJS, Prisma, `infra/` or
`platform`, a controller importing a repository, a module missing from the config, and a
cycle in the config.
