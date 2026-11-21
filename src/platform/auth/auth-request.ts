import type { Request } from 'express';
import type { DataScope } from '../context/request-context';
import type { AccessClaims } from './access-token';

/** A request after the auth guard: who is calling, and which data the request may touch. */
export interface AuthRequest extends Request {
  auth?: AccessClaims;
  coreScope?: DataScope;
  /** Set by the guard only, for a request that carried the integration server key. */
  coreSystem?: boolean;
}
