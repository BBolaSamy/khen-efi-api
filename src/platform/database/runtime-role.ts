/** What PostgreSQL says about the role the service is connected as. */
export interface RoleFacts {
  role: string;
  superuser: boolean;
  bypassRls: boolean;
  ownsSchema: boolean;
  ownedTables: number;
}

/**
 * The service must connect as a role that row-level security applies to: not a superuser,
 * not BYPASSRLS, and owning nothing. Returns the reason to refuse, or null when safe.
 */
export function unsafeRoleReason(facts: RoleFacts): string | null {
  if (facts.superuser) return `role "${facts.role}" is a superuser`;
  if (facts.bypassRls) return `role "${facts.role}" bypasses row-level security`;
  if (facts.ownsSchema) return `role "${facts.role}" owns the public schema`;
  if (facts.ownedTables > 0) return `role "${facts.role}" owns ${facts.ownedTables} table(s)`;
  return null;
}

export const ROLE_FACTS_SQL = `
  SELECT r.rolname AS role,
         r.rolsuper AS superuser,
         r.rolbypassrls AS "bypassRls",
         EXISTS (SELECT 1 FROM pg_namespace n
                  WHERE n.nspname = 'public' AND n.nspowner = r.oid) AS "ownsSchema",
         (SELECT count(*)::int FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relowner = r.oid) AS "ownedTables"
    FROM pg_roles r
   WHERE r.rolname = current_user`;
