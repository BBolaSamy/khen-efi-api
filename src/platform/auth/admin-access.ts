/**
 * Port: is this account a church admin, and of which church? Implemented by identity (the
 * admin permission arrives with Church Admin's user sync); the admin routes ask it.
 */
export interface AdminAccess {
  /** The church this account administers, or null when it holds no admin permission. */
  adminChurch(accountId: string): Promise<string | null>;
}

export const ADMIN_ACCESS = Symbol('ADMIN_ACCESS');
