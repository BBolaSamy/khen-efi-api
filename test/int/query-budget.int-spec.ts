import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { PrismaService } from '../../src/platform/database/prisma.service';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { http } from './http';
import { integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';

/**
 * S-077: the daily path stays cheap. Each call of the app's hot path has a query budget; a
 * change that adds queries to it must raise the budget here, on purpose.
 */
describe('S-077 query budget of the daily path', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let bearer: string;
  let mina: string;
  let queries = 0;
  const today = cairoToday();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(200);
    await put('cohorts/svc-primary', { name: 'ابتدائي', kind: 'service' });
    await put('cohorts/class-4a', {
      name: 'رابعة',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 4,
    });
    await put('people/5512', personBody());
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    const guardian = await signedInAccount(app, owner);
    bearer = guardian.bearer;
    mina = (
      await http(app)
        .post('/v1/profiles/join')
        .set('Authorization', bearer)
        .send({
          op_id: randomUUID(),
          name: 'مينا عادل فهيم',
          birth_date: '2015-03-14',
          phone: '01012345678',
        })
        .expect(200)
    ).body.profile_id;
    app.get(PrismaService).onQuery(() => (queries += 1));
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const count = async (fn: () => Promise<unknown>) => {
    queries = 0;
    await fn();
    return queries;
  };

  it('reads and marks a day within a fixed number of queries', async () => {
    // Warm: published program versions and reference data are read once per process.
    await http(app)
      .get(`/v1/profiles/${mina}/days/${today}`)
      .set('Authorization', bearer)
      .expect(200);
    await http(app).get(`/v1/profiles/${mina}/progress`).set('Authorization', bearer).expect(200);
    const day = await count(() =>
      http(app).get(`/v1/profiles/${mina}/days/${today}`).set('Authorization', bearer).expect(200),
    );
    const mark = await count(() =>
      http(app)
        .post(`/v1/profiles/${mina}/days/${today}/marks`)
        .set('Authorization', bearer)
        .send({ op_id: randomUUID(), item: 'bible', value: 1 })
        .expect(200),
    );
    const progress = await count(() =>
      http(app).get(`/v1/profiles/${mina}/progress`).set('Authorization', bearer).expect(200),
    );
    // Measured after S-077 (BEGIN, set_config and COMMIT included; two units of work: the
    // feature guard's and the request's). Raise a budget only on purpose.
    expect(day).toBeLessThanOrEqual(21);
    expect(mark).toBeLessThanOrEqual(29);
    expect(progress).toBeLessThanOrEqual(19);
    expect(day).toBeGreaterThan(5); // the counter counts
  });
});
