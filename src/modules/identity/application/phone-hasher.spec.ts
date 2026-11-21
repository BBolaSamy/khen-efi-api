import type { AppConfig } from '../../../platform/config/config';
import { PhoneHasher } from './phone-hasher';

describe('PhoneHasher', () => {
  const hasher = new PhoneHasher({ phoneHmacKey: 'k'.repeat(40) } as AppConfig);

  it('hashes every written form of a number to the same value', () => {
    expect(hasher.hash('01001234567')).toBe(hasher.hash('+20 100 123 4567'));
    expect(hasher.hash('01001234567')).not.toContain('1001234567');
  });

  it('gives null for something that is not a mobile number', () => {
    expect(hasher.hash('12345')).toBeNull();
  });
});
