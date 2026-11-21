// Writes docs/routes.md from the controllers (S-076). Never edit that file by hand.
//   npm run routes            write it
//   npm run routes -- --check fail if the committed file differs from the generated one
import 'reflect-metadata';
import { readFileSync, writeFileSync } from 'node:fs';
import { createApp } from '../src/bootstrap';
import { listRoutes, routesMarkdown } from '../src/platform/openapi/routes';

async function main(): Promise<void> {
  process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
  process.env.LOG_LEVEL = 'silent';
  process.env.AUTH_TOKEN_SECRET ??= 'routes-generation-only-0123456789abcdef';
  process.env.PHONE_HMAC_KEY ??= 'routes-generation-only-0123456789abcdef';
  const app = await createApp();
  const text = routesMarkdown(listRoutes(app));
  await app.close();
  if (process.argv.includes('--check')) {
    if (readFileSync('docs/routes.md', 'utf8') !== text) {
      console.error('docs/routes.md is out of date: run `npm run routes` and commit the result');
      process.exit(1);
    }
    console.log('docs/routes.md is up to date');
    return;
  }
  writeFileSync('docs/routes.md', text);
  console.log('docs/routes.md written');
}

void main();
