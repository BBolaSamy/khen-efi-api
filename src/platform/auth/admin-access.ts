/**
 * Port: is this account a system admin of the dashboard (S-106), and with which role? Provided
 * by identity (its own users, with a password; nothing from Church Admin). A system admin sees
 * every church.
 */
export interface AdminAccess {
  /** The role of an active system admin, or null for anyone else. */
  systemAdmin(accountId: string): Promise<{ role: 'owner' | 'admin' } | null>;
}

export const ADMIN_ACCESS = Symbol('ADMIN_ACCESS');
