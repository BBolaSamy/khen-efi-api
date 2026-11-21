// Writes openapi.json from the controllers and DTOs. Never edit that file by hand.
//   npm run openapi            write it
//   npm run openapi -- --check fail if the committed file differs from the generated one
import 'reflect-metadata';
import { readFileSync, writeFileSync } from 'node:fs';
import { createApp } from '../src/bootstrap';
import { buildOpenApiDocument } from '../src/platform/openapi/openapi';

async function main(): Promise<void> {
  process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
  process.env.LOG_LEVEL = 'silent';
  process.env.AUTH_TOKEN_SECRET ??= 'openapi-generation-only-0123456789abcdef';
  process.env.PHONE_HMAC_KEY ??= 'openapi-generation-only-0123456789abcdef';
  const app = await createApp();
  const text = `${JSON.stringify(buildOpenApiDocument(app), null, 2)}\n`;
  await app.close();

  if (process.argv.includes('--check')) {
    const committed = readFileSync('openapi.json', 'utf8');
    if (committed !== text) {
      console.error('openapi.json is out of date: run `npm run openapi` and commit the result');
      process.exit(1);
    }
    console.log('openapi.json is up to date');
    return;
  }
  writeFileSync('openapi.json', text);
  console.log('openapi.json written');
}

void main();
