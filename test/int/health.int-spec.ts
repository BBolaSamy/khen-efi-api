import { INestApplication } from '@nestjs/common';
import { createApp } from '../../src/bootstrap';
import { http } from './http';

describe('GET /health (real PostgreSQL)', () => {
  let app: INestApplication;

  afterEach(async () => {
    await app?.close();
  });

  it('returns 200 and the version when the database is reachable', async () => {
    app = await createApp();
    await app.init();
    const res = await http(app).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
    expect(typeof res.body.version).toBe('string');
  });

  it('returns 503 when the database is down', async () => {
    const original = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://core_app:wrong@127.0.0.1:1/core_test';
    try {
      app = await createApp();
      await app.init();
      const res = await http(app).get('/health').expect(503);
      expect(res.body).toMatchObject({ status: 'error', database: 'down' });
    } finally {
      process.env.DATABASE_URL = original;
    }
  });
});
