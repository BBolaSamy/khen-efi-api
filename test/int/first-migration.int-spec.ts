import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ChurchAdminExport, importExport } from '../../scripts/church-admin-import-lib';
import { createApp } from '../../src/bootstrap';
import { ownerClient, resetDatabase } from './db';
import { http } from './http';
import { INTEGRATION_KEY, integrationPut } from './integration';

const EXPORT = JSON.parse(
  readFileSync('test/fixtures/church-admin-export.json', 'utf8'),
) as ChurchAdminExport;

describe('S-055 first migration from Church Admin', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const send = async (path: string, body: object) => (await integrationPut(app, path, body)).status;
  const counts = async (): Promise<Record<string, number>> => {
    const res = await http(app)
      .get('/v1/integration/counts')
      .set('X-Integration-Key', INTEGRATION_KEY)
      .expect(200);
    return res.body as Record<string, number>;
  };

  it('loads the export through the real endpoints, and the counts equal Church Admin', async () => {
    const report = await importExport(EXPORT, send);
    expect(report.failed).toEqual([]);
    await expect(counts()).resolves.toEqual({
      people: EXPORT.people.length,
      users: EXPORT.users.length,
      cohorts: EXPORT.cohorts.length,
      assignments: EXPORT.memberships.length + EXPORT.assignments.length,
    });
  });

  it('reconciliation then finds no difference', async () => {
    const kinds = {
      person: EXPORT.people.map((p) => p.ref),
      user: EXPORT.users.map((u) => u.uid),
      cohort: EXPORT.cohorts.map((c) => c.ref),
      assignment: [...EXPORT.memberships, ...EXPORT.assignments].map((a) => a.ref),
    };
    for (const [kind, refs] of Object.entries(kinds)) {
      const res = await http(app)
        .post('/v1/integration/reconcile')
        .set('X-Integration-Key', INTEGRATION_KEY)
        .send({
          run_id: randomUUID(),
          kind,
          items: refs.map((ref) => ({ ref, updated_at: '2026-11-21T08:00:00Z' })),
          last_page: true,
        })
        .expect(200);
      expect({ kind, ...res.body }).toEqual({
        kind,
        missing: [],
        stale: [],
        extra: [],
        done: true,
      });
    }
  });

  it('running it again changes nothing', async () => {
    const before = await counts();
    const statuses: number[] = [];
    await importExport(EXPORT, async (path, body) => {
      const res = await integrationPut(app, path, body);
      statuses.push(res.status);
      expect(res.body.applied).toBe(false);
      return res.status;
    });
    expect(new Set(statuses)).toEqual(new Set([200]));
    await expect(counts()).resolves.toEqual(before);
  });
});
