import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import * as logging from '../../src/platform/logging/logger';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, INTEGRATION_KEY, integrationPut, personBody } from './integration';

describe('S-054 nightly reconciliation', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    for (const ref of ['5512', '5514', '5599']) {
      await integrationPut(
        app,
        `people/${ref}`,
        personBody({ updated_at: '2026-11-21T09:00:00Z' }),
      ).expect(200);
    }
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const page = (body: object) =>
    http(app)
      .post('/v1/integration/reconcile')
      .set('X-Integration-Key', INTEGRATION_KEY)
      .send(body);
  const item = (ref: string, time = '09:00') => ({ ref, updated_at: `2026-11-21T${time}:00Z` });

  it('answers per page what is missing or stale, and on the last page what was not sent', async () => {
    const runId = randomUUID();
    const first = await page({
      run_id: runId,
      kind: 'person',
      items: [item('5512'), item('5514', '11:00')],
      last_page: false,
    }).expect(200);
    expect(first.body).toEqual({ missing: [], stale: ['5514'], extra: null, done: false });
    const last = await page({
      run_id: runId,
      kind: 'person',
      items: [item('5530')],
      last_page: true,
    }).expect(200);
    expect(last.body).toEqual({ missing: ['5530'], stale: [], extra: ['5599'], done: true });

    const run = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.reconcileRun.findUniqueOrThrow({ where: { id: runId } }),
    );
    expect(run).toMatchObject({
      kind: 'person',
      sent: 3,
      missing: 1,
      stale: 1,
      extra: 1,
      finishedAt: expect.any(Date),
    });
    // A finished run takes no more pages.
    await page({ run_id: runId, kind: 'person', items: [], last_page: true }).expect(409);
  });

  it('a difference left after the resend raises an alert; a clean run does not', async () => {
    const error = jest.spyOn(logging.logger, 'error');
    try {
      const all = [item('5512'), item('5514'), item('5599')];
      await page({
        run_id: randomUUID(),
        kind: 'person',
        items: all,
        last_page: true,
        after_resend: true,
      }).expect(200);
      expect(error).not.toHaveBeenCalled();
      const res = await page({
        run_id: randomUUID(),
        kind: 'person',
        items: [...all, item('5530')],
        last_page: true,
        after_resend: true,
      }).expect(200);
      expect(res.body.missing).toEqual(['5530']);
      expect(error).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'person', left: 1 }),
        'reconciliation: differences remain after the resend',
      );
    } finally {
      error.mockRestore();
    }
  });

  it('needs the server key', async () => {
    await http(app)
      .post('/v1/integration/reconcile')
      .send({ run_id: randomUUID(), kind: 'person', items: [], last_page: true })
      .expect(401);
  });
});
