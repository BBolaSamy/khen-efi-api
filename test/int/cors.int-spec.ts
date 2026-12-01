import { INestApplication } from '@nestjs/common';
import { createApp } from '../../src/bootstrap';
import { http } from './http';

describe('S-093 CORS: browser apps call only from the listed origins', () => {
  const original = process.env.CORS_ORIGINS;
  let app: INestApplication | undefined;

  afterEach(async () => {
    process.env.CORS_ORIGINS = original ?? '';
    await app?.close();
    app = undefined;
  });

  async function start(origins: string): Promise<INestApplication> {
    // Empty, not deleted: @prisma/client reloads missing variables from .env when imported.
    process.env.CORS_ORIGINS = origins;
    app = await createApp();
    await app.init();
    return app;
  }

  it('answers the preflight of a listed origin, with the headers the apps send', async () => {
    const res = await http(await start('https://admin.example.org,http://localhost:*'))
      .options('/v1/profiles')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set(
        'Access-Control-Request-Headers',
        'authorization,x-app-version,x-request-id,x-client-app,x-client-version',
      )
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    for (const header of [
      'Authorization',
      'X-App-Version',
      'X-Request-Id',
      'X-Client-App',
      'X-Client-Version',
    ]) {
      expect(res.headers['access-control-allow-headers']).toContain(header);
    }
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('lets a listed origin read the answer and its request id', async () => {
    const res = await http(await start('https://admin.example.org'))
      .get('/health')
      .set('Origin', 'https://admin.example.org')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBe('https://admin.example.org');
    expect(res.headers['access-control-expose-headers']).toMatch(/X-Request-Id/);
  });

  it('gives no CORS header to an origin that is not listed', async () => {
    const res = await http(await start('https://admin.example.org'))
      .get('/health')
      .set('Origin', 'https://evil.example.org')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sends no CORS header at all when no origin is set', async () => {
    const res = await http(await start(''))
      .get('/health')
      .set('Origin', 'https://admin.example.org')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
