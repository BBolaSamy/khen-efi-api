import type { Config } from 'jest';

// End-to-end: the real service listening on a real port, called over HTTP with tokens from
// the Firebase Auth Emulator, against PostgreSQL. Records examples for the Postman collection.
const config: Config = {
  rootDir: '.',
  testEnvironment: 'node',
  roots: ['<rootDir>/test/e2e'],
  testRegex: '.*\\.e2e-spec\\.ts$',
  transform: { '^.+\\.ts$': 'ts-jest' },
  moduleFileExtensions: ['ts', 'js', 'json'],
  globalSetup: '<rootDir>/test/int/global-setup.ts',
  setupFiles: ['<rootDir>/test/e2e/env.ts'],
  testTimeout: 60000,
};

export default config;
