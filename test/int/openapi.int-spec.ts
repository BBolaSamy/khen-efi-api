import { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { createApp } from '../../src/bootstrap';
import { http } from './http';

describe('S-006 OpenAPI contract', () => {
  const originalEnvironment = process.env.ENVIRONMENT;
  const originalEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  let app: INestApplication | undefined;

  afterEach(async () => {
    process.env.ENVIRONMENT = originalEnvironment;
    process.env.FIREBASE_AUTH_EMULATOR_HOST = originalEmulator;
    await app?.close();
    app = undefined;
  });

  async function start(environment: string): Promise<INestApplication> {
    process.env.ENVIRONMENT = environment;
    // Production refuses the Auth Emulator, as on a real server.
    if (environment === 'production')
      // Empty, not deleted: @prisma/client reloads missing variables from .env when imported.
      process.env.FIREBASE_AUTH_EMULATOR_HOST = '';
    app = await createApp();
    await app.init();
    return app;
  }

  it('serves Swagger UI at /docs outside production', async () => {
    const res = await http(await start('staging'))
      .get('/docs/')
      .expect(200);
    expect(res.text).toContain('swagger-ui');
  });

  it('does not serve /docs in production', async () => {
    await http(await start('production'))
      .get('/docs/')
      .expect(404);
  });

  it('commits a contract that carries the error shape and every shared error code', () => {
    const doc = JSON.parse(readFileSync('openapi.json', 'utf8')) as {
      components: { schemas: Record<string, { enum?: string[]; properties?: object }> };
    };
    expect(Object.keys(doc.components.schemas.ErrorBodyDto?.properties ?? {})).toEqual([
      'error',
      'request_id',
    ]);
    expect(doc.components.schemas.ErrorCode?.enum).toEqual(
      expect.arrayContaining([
        'bad_request',
        'unauthenticated',
        'token_expired',
        'forbidden',
        'user_not_provisioned',
        'feature_disabled',
        'not_found',
        'person_not_synced',
        'conflict',
        'validation_failed',
        'rate_limited',
      ]),
    );
  });
});
