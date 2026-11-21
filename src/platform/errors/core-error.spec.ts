import { CoreError } from './core-error';
import { ERROR_CODES, ERROR_STATUS } from './error-codes';

describe('CoreError', () => {
  it('carries the status of its code and a default message', () => {
    const e = new CoreError('feature_disabled');
    expect(e.status).toBe(403);
    expect(e.message).toBe('The feature is off for this profile');
    expect(e.details).toEqual({});
  });

  it('keeps a custom message and details', () => {
    const e = new CoreError('validation_failed', 'bad day', { field: 'day' });
    expect(e).toMatchObject({ status: 422, message: 'bad day', details: { field: 'day' } });
  });

  it('defines every code of docs/api-conventions.md with its status', () => {
    expect(ERROR_STATUS).toMatchObject({
      bad_request: 400,
      unauthenticated: 401,
      token_expired: 401,
      forbidden: 403,
      user_not_provisioned: 403,
      feature_disabled: 403,
      not_found: 404,
      person_not_synced: 404,
      conflict: 409,
      validation_failed: 422,
      rate_limited: 429,
    });
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });
});
