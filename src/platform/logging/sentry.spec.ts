jest.mock('@sentry/node', () => ({ init: jest.fn(), captureException: jest.fn() }));

import * as Sentry from '@sentry/node';
import { captureError, initSentry, sentryEnabled } from './sentry';

describe('sentry', () => {
  it('does nothing when SENTRY_DSN is not set', () => {
    initSentry(undefined, 'local', 'dev');
    expect(() => captureError(new Error('x'))).not.toThrow();
    expect(Sentry.init).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(sentryEnabled()).toBe(false);
  });

  it('sends errors once a DSN is set, without personal data', () => {
    initSentry('https://key@sentry.example/1', 'staging', 'abc123');
    captureError(new Error('boom'), { job: 'nightly-close' });
    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ environment: 'staging', release: 'abc123', sendDefaultPii: false }),
    );
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { job: 'nightly-close' },
    });
  });
});
