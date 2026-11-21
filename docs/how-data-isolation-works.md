# How data isolation works

Read this before touching `src/platform/database` or an RLS policy (story S-004).

## A request

1. `RequestContextMiddleware` opens an async context for the request (`origin: 'http'`).
2. The auth guard (S-010) checks the session and that the account may open the profile in the
   path, then puts `{ tenantId, profileId, accountId }` on `request.coreScope`.
3. `TransactionInterceptor` (global) opens one transaction with `UnitOfWork.run(scope, ...)`.
   Its first statement is `set_config('app.tenant_id' | 'app.profile_id' | 'app.account_id', ..., true)`,
   which is `SET LOCAL`: the values end with the transaction.
4. Repositories use `Db.client`, the transaction of the current unit. Outside a unit it throws.
5. The handler returns, the transaction commits; on any error it rolls back.

The service connects as `core_app`, which owns nothing and is not `BYPASSRLS`; it refuses to
start otherwise. `profile` and `account_profile` have RLS **enabled and forced**:

```sql
USING (tenant_id = app_tenant_id() AND (profile_id = app_profile_id() OR app_is_system()))
```

Unset settings are NULL, and NULL matches nothing: a query that forgets its `where`, or runs
outside a unit of work, returns no personal row.

## System work across profiles

Nightly close, sync and outbox handlers need every profile of a church. They use
`SystemWork.forTenant(tenantId, fn)`, which sets `app.system = 'on'` for that tenant only.
`SystemWork.tenantIds()` lists the tenants to loop over.

It is not reachable from a controller:

- `npm run check:boundaries` fails if any `api/` file imports `system-work`.
- `SystemWork.forTenant` throws when called while handling an HTTP request.

A service method that a controller calls never uses `SystemWork`; jobs and event handlers call
their own service methods.

## Endpoints without a transaction

`@NoTransaction()` on a controller or handler, for `/health` only so far.
