// Writes openapi.json from the controllers and DTOs. Never edit that file by hand.
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { createApp } from '../src/bootstrap';
import { buildOpenApiDocument } from '../src/platform/openapi/openapi';

async function main(): Promise<void> {
  process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
  const app = await createApp();
  const document = buildOpenApiDocument(app);
  writeFileSync('openapi.json', `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
  console.log('openapi.json written');
}

void main();
