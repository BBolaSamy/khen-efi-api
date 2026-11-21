/**
 * Error codes of the contract (docs/api-conventions.md), defined once.
 * Codes are part of /v1: add new ones, never rename or remove one.
 */
export const ERROR_STATUS = {
  bad_request: 400,
  unauthenticated: 401,
  token_expired: 401,
  forbidden: 403,
  user_not_provisioned: 403,
  feature_disabled: 403,
  profile_locked: 403,
  not_found: 404,
  person_not_synced: 404,
  conflict: 409,
  validation_failed: 422,
  rate_limited: 429,
  internal_error: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export const ERROR_CODES = Object.keys(ERROR_STATUS) as ErrorCode[];

const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  bad_request: 'The request is malformed',
  unauthenticated: 'No valid token',
  token_expired: 'The access token has expired; refresh it',
  forbidden: 'No permission on this resource',
  user_not_provisioned: 'This user has not been synced from Church Admin yet',
  feature_disabled: 'The feature is off for this profile',
  profile_locked: 'This profile has a PIN: unlock it first',
  not_found: 'Unknown resource',
  person_not_synced: 'This person has not reached the Core yet',
  conflict: 'The current state does not allow this action',
  validation_failed: 'A field is invalid',
  rate_limited: 'Too many attempts',
  internal_error: 'Something went wrong on our side',
};

export function defaultMessage(code: ErrorCode): string {
  return DEFAULT_MESSAGES[code];
}
