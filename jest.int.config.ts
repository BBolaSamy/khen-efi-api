import type { Config } from 'jest';

// Tests run in the servers' time zone (the image sets TZ=Africa/Cairo) on any machine (S-099).
process.env.TZ = 'Africa/Cairo';

// Integration tests: a real PostgreSQL (docker compose or `npm run db:local`).
// globalSetup applies every migration to the test database as core_owner.
const config: Config = {
  rootDir: '.',
  testEnvironment: 'node',
  roots: ['<rootDir>/test/int', '<rootDir>/src'],
  testRegex: '.*\\.int-spec\\.ts$',
  transform: { '^.+\\.ts$': 'ts-jest' },
  moduleFileExtensions: ['ts', 'js', 'json'],
  globalSetup: '<rootDir>/test/int/global-setup.ts',
  setupFiles: ['<rootDir>/test/int/env.ts'],
  testTimeout: 30000,
};

export default config;
