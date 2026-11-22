import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-078 restore check', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let admin: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    await integrationPut(app, 'people/5512', { ...personBody(), updated_at: AT }).expect(200);
    await integrationPut(app, 'people/800', {
      ...personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      updated_at: AT,
    }).expect(200);
    await integrationPut(app, 'users/uid-800', {
      person_ref: '800',
      state: 'approved',
      admin: true,
      updated_at: AT,
    }).expect(200);
    const guardian = await signedInAccount(app, owner);
    const mina = (
      await http(app)
        .post('/v1/profiles/join')
        .set('Authorization', guardian.bearer)
        .send({
          op_id: randomUUID(),
          name: 'مينا عادل فهيم',
          birth_date: '2015-03-14',
          phone: '01012345678',
        })
        .expect(200)
    ).body.profile_id as string;
    await http(app)
      .post(`/v1/profiles/${mina}/days/${cairoToday()}/marks`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(200);
    const res = await http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: await signedIn(CHURCH_ADMIN_PROJECT, 'uid-800'), client_app: 'core-admin' })
      .expect(200);
    admin = `Bearer ${res.body.access_token as string}`;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  it('returns row counts per table for the church and the latest marked day', async () => {
    const res = await http(app).get('/v1/admin/integrity').set('Authorization', admin).expect(200);
    expect(res.body).toMatchObject({
      latest_day: cairoToday(),
      migration: expect.stringMatching(/^\d{14}_/),
    });
    const tables = new Map(
      (res.body.tables as { table: string; rows: number }[]).map((t) => [t.table, t.rows]),
    );
    const truth = await asSystem(owner, CHURCH_ID, async (tx) => ({
      profile: await tx.profile.count({ where: { tenantId: CHURCH_ID } }),
      day_log: await tx.dayLog.count({ where: { tenantId: CHURCH_ID } }),
      mark_event: await tx.markEvent.count({ where: { tenantId: CHURCH_ID } }),
      account_profile: await tx.accountProfile.count({ where: { tenantId: CHURCH_ID } }),
    }));
    for (const [table, rows] of Object.entries(truth))
      expect({ table, rows: tables.get(table) }).toEqual({ table, rows });
    expect(tables.has('access_log')).toBe(true);
    expect(tables.has('client_app')).toBe(false); // no church column: not the church's data
  });

  it('only for an admin', async () => {
    const guardian = await signedInAccount(app, owner);
    await http(app).get('/v1/admin/integrity').set('Authorization', guardian.bearer).expect(403);
  });
});
