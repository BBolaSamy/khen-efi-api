// Integration tests run against the test database, never the development one.
import { existsSync } from 'node:fs';
import { waitUntilClearOfMidnight } from './clear-of-midnight';

// S-108: a test file that took "today" before Cairo midnight must not run after it.
waitUntilClearOfMidnight();

if (existsSync('.env')) process.loadEnvFile('.env');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
process.env.MIGRATION_DATABASE_URL =
  process.env.TEST_MIGRATION_DATABASE_URL ?? process.env.MIGRATION_DATABASE_URL;
process.env.ENVIRONMENT ??= 'test';
process.env.AUTH_TOKEN_SECRET ??= 'integration-test-secret-0123456789abcdef';
process.env.PHONE_HMAC_KEY ??= 'integration-test-phone-key-0123456789abcdef';
// Church Admin's server key, and the church it speaks for (test/int/integration.ts).
process.env.INTEGRATION_API_KEY ??= 'integration-test-server-key-0123456789abcdef';
process.env.INTEGRATION_TENANT_ID ??= '01937000-0000-7000-8000-00000000c4a1';
process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? 'silent';
// Tests count queries (S-056, S-077).
process.env.PRISMA_QUERY_EVENTS = '1';
// Tests drive the outbox worker by hand.
process.env.OUTBOX_WORKER = 'off';
// Firebase Auth Emulator mode: emulator-format tokens, verified by firebase-admin itself.
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
