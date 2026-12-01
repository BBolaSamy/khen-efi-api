import type { Config } from 'jest';

// Tests run in the servers' time zone (the image sets TZ=Africa/Cairo) on any machine: a
// runner in UTC once found a summer-time test that passed only on a Cairo laptop (S-099).
process.env.TZ = 'Africa/Cairo';

// Unit tests: fast, no database. Live next to the code as *.spec.ts.
const config: Config = {
  rootDir: '.',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/scripts'],
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.ts$': 'ts-jest' },
  moduleFileExtensions: ['ts', 'js', 'json'],
};

export default config;
