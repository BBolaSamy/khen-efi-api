// Integration tests run against the test database, never the development one.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
process.env.MIGRATION_DATABASE_URL =
  process.env.TEST_MIGRATION_DATABASE_URL ?? process.env.MIGRATION_DATABASE_URL;
process.env.ENVIRONMENT ??= 'test';
process.env.AUTH_TOKEN_SECRET ??= 'integration-test-secret-0123456789abcdef';
process.env.PHONE_HMAC_KEY ??= 'integration-test-phone-key-0123456789abcdef';
process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? 'silent';
// Tests drive the outbox worker by hand.
process.env.OUTBOX_WORKER = 'off';
// Firebase Auth Emulator mode: emulator-format tokens, verified by firebase-admin itself.
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
