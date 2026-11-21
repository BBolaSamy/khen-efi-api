import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp } from '../../src/bootstrap';
import { CoreEventsService } from '../../src/modules/integration';
import { verify } from '../../src/modules/integration/domain/core-events';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, INTEGRATION_KEY, integrationPut, personBody } from './integration';

const SECRET = 'core-events-int-secret-0123456789abcdef';

/** Church Admin's coreEvents function, played by a local server. */
class FakeChurchAdmin {
  readonly received: { headers: IncomingHttpHeaders; body: string }[] = [];
  statuses: number[] = [];
  private server!: Server;
  url = '';

  async start() {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        this.received.push({ headers: req.headers, body });
        res.statusCode = this.statuses.shift() ?? 200;
        res.end('{}');
      });
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/coreEvents`;
  }

  stop() {
    return new Promise<void>((r) => this.server.close(() => r()));
  }
}

describe('S-059 events to Church Admin', () => {
  const church = new FakeChurchAdmin();
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    await church.start();
    process.env.CHURCH_ADMIN_EVENTS_URL = church.url;
    process.env.CHURCH_ADMIN_EVENTS_SECRET = SECRET;
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await integrationPut(app, 'people/5512', personBody()).expect(200); // creates the church
    church.received.length = 0;
    church.statuses = [];
  });

  afterAll(async () => {
    delete process.env.CHURCH_ADMIN_EVENTS_URL;
    delete process.env.CHURCH_ADMIN_EVENTS_SECRET;
    await app.close();
    await owner.$disconnect();
    await church.stop();
  });

  const send = (type: string, data: Record<string, unknown>) =>
    app
      .get(SystemWork)
      .forTenant(CHURCH_ID, () => app.get(CoreEventsService).send(CHURCH_ID, type, data));
  const delivery = (id: string) =>
    asSystem(owner, CHURCH_ID, (tx) =>
      tx.webhookDelivery.findUniqueOrThrow({ where: { id }, include: { attemptsLog: true } }),
    );
  const ping = () =>
    http(app).post('/v1/admin/integration/ping').set('X-Integration-Key', INTEGRATION_KEY);

  it('posts the signed envelope; ping reports the result', async () => {
    const res = await ping().expect(200);
    expect(res.body).toEqual({ status: 'delivered', http_status: 200, error: null });
    const [got] = church.received;
    const body = JSON.parse(got!.body) as Record<string, unknown>;
    expect(body).toEqual({
      id: expect.stringMatching(/^evt_/),
      type: 'ping',
      occurred_at: expect.any(String),
      data: {},
    });
    expect(got!.headers['x-core-event-id']).toBe(body.id);
    const ts = Number(got!.headers['x-core-timestamp']);
    expect(
      verify(got!.body, ts, String(got!.headers['x-core-signature']), SECRET, new Date()),
    ).toBe(true);
    expect(
      verify(got!.body, ts, String(got!.headers['x-core-signature']), `${SECRET}x`, new Date()),
    ).toBe(false);
  });

  it('records every attempt; a failure is retried later with backoff; a 2xx ends it', async () => {
    church.statuses = [500];
    const { id } = await send('ping', {});
    await app.get(OutboxWorker).drain(10);
    let d = await delivery(id);
    expect(d).toMatchObject({ status: 'pending', attempts: 1 });
    expect(d.attemptsLog.map((a) => a.httpStatus)).toEqual([500]);
    const next = await owner.outbox.findFirstOrThrow({
      where: { type: 'church_admin.deliver', status: 'pending' },
    });
    expect(next.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 2000);

    await owner.outbox.updateMany({
      where: { status: 'pending' },
      data: { nextAttemptAt: new Date(0) },
    });
    await app.get(OutboxWorker).drain(10);
    d = await delivery(id);
    expect(d).toMatchObject({ status: 'delivered', attempts: 2, deliveredAt: expect.any(Date) });
    expect(d.attemptsLog.map((a) => a.httpStatus)).toEqual([500, 200]);
    expect(church.received).toHaveLength(2);
    // Both attempts carried the same message id: Church Admin applies it once.
    expect(new Set(church.received.map((r) => r.headers['x-core-event-id'])).size).toBe(1);
  });

  it('gives up after the last attempt', async () => {
    church.statuses = [503];
    const { id } = await send('ping', {});
    await asSystem(owner, CHURCH_ID, (tx) =>
      tx.webhookDelivery.update({ where: { id }, data: { attempts: 7 } }),
    );
    await app.get(OutboxWorker).drain(10);
    await expect(delivery(id)).resolves.toMatchObject({ status: 'failed', attempts: 8 });
    await expect(
      owner.outbox.count({ where: { type: 'church_admin.deliver', status: 'pending' } }),
    ).resolves.toBe(0);
  });

  it('with no URL configured, events are recorded as skipped and nothing fails', async () => {
    delete process.env.CHURCH_ADMIN_EVENTS_URL;
    const bare = await createApp();
    await bare.init();
    try {
      const { id, status } = await bare
        .get(SystemWork)
        .forTenant(CHURCH_ID, () => bare.get(CoreEventsService).send(CHURCH_ID, 'ping', {}));
      expect(status).toBe('skipped');
      await expect(delivery(id)).resolves.toMatchObject({ status: 'skipped', attempts: 0 });
      await expect(owner.outbox.count({ where: { type: 'church_admin.deliver' } })).resolves.toBe(
        0,
      );
      const res = await http(bare)
        .post('/v1/admin/integration/ping')
        .set('X-Integration-Key', INTEGRATION_KEY)
        .expect(200);
      expect(res.body).toEqual({
        status: 'skipped',
        http_status: null,
        error: 'no URL configured',
      });
    } finally {
      await bare.close();
      process.env.CHURCH_ADMIN_EVENTS_URL = church.url;
    }
  });

  it('ping needs the server key', async () => {
    await http(app).post('/v1/admin/integration/ping').expect(401);
  });
});
