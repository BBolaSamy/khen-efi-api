import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DayClosed } from '../../src/modules/progress';
import { PrismaService } from '../../src/platform/database/prisma.service';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { Outbox } from '../../src/platform/outbox/outbox';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-056 cohorts and class summary', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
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
    await put('cohorts/class-5b', {
      name: 'خامسة',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 5,
    });
    await put('people/5512', personBody());
    await put(
      'people/5513',
      personBody({ name: 'بولا عادل فهيم', birth_date: '2015-06-01', phones: {} }),
    );
    await put(
      'people/5514',
      personBody({
        name: 'مريم عادل فهيم',
        gender: 'female',
        birth_date: '2017-01-01',
        phones: {},
      }),
    );
    for (const ref of ['900', '901', '902']) {
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      );
    }
    for (const ref of ['5512', '5513', '5514']) {
      await put(`assignments/m-${ref}`, {
        kind: 'membership',
        person_ref: ref,
        cohort_ref: 'class-4a',
      });
    }
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      scope: { gender: 'male' },
      permissions: ['view'],
    });
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-5b',
      permissions: ['view'],
    });
    await put('assignments/a-902', { kind: 'priest', person_ref: '902' });
    for (const c of await asSystem(owner, CHURCH_ID, (tx) => tx.cohort.findMany()))
      ids[c.externalRef] = c.id;
    for (const p of await asSystem(owner, CHURCH_ID, (tx) => tx.profile.findMany()))
      ids[p.personRef!] = p.id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const summary = (bearer: string, cohort = 'class-4a') =>
    http(app).get(`/v1/cohorts/${ids[cohort]}/summary`).set('Authorization', bearer);
  const deliverAll = async () => {
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
  };

  it('lists the cohorts the caller may follow: his own, or all for the priest', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const mine = await http(app).get('/v1/cohorts').set('Authorization', servant).expect(200);
    expect(mine.body.items.map((c: { ref: string }) => c.ref)).toEqual(['class-4a']);
    expect(mine.body.items[0]).toEqual({
      id: ids['class-4a'],
      ref: 'class-4a',
      name: 'رابعة',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 4,
      deleted: false,
      updated_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
    const priest = await servantSession(app, 'uid-902', '902');
    const all = await http(app).get('/v1/cohorts').set('Authorization', priest).expect(200);
    expect(all.body.items.map((c: { ref: string }) => c.ref).sort()).toEqual([
      'class-4a',
      'class-5b',
      'svc-primary',
      'svc-primary:servants', // the service's servants, for the priest (S-065)
    ]);
  });

  it('summarizes each member within the scope of the assignment (boys only here)', async () => {
    const guardian = await signedInAccount(app, owner);
    await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
      })
      .expect(200);
    await http(app)
      .post(`/v1/profiles/${ids['5512']}/days/${today}/marks`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(200);
    await deliverAll();

    const servant = await servantSession(app, 'uid-900', '900');
    const res = await summary(servant).expect(200);
    expect(res.body).toMatchObject({ cohort_id: ids['class-4a'], day: today });
    expect(res.body.items).toEqual([
      {
        person_ref: '5512',
        linked: true,
        marked_today: true,
        complete_days_7d: 0,
        streak: 1, // one counted mark (assumption 34)
        level: 1,
        part: 1,
        needs_encouragement: false,
        tree_thirst_state: 'none',
        last_communion: null,
      },
      {
        person_ref: '5513',
        linked: false,
        marked_today: false,
        complete_days_7d: 0,
        streak: 0,
        level: 1,
        part: 1,
        needs_encouragement: false,
        tree_thirst_state: 'none',
        last_communion: null,
      },
    ]);
  });

  it('counts complete days of the last 7, and flags a linked member who went quiet', async () => {
    const guardian = await signedInAccount(app, owner);
    await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
      })
      .expect(200);
    await stored((tx) =>
      tx.dailySummary.createMany({
        data: [5, 4, 3, 9].map((n) => ({
          tenantId: CHURCH_ID,
          profileId: ids['5512']!,
          day: dayToDate(addDays(today, -n)),
          marked: true,
          complete: true,
          closed: true,
        })),
      }),
    );
    const servant = await servantSession(app, 'uid-900', '900');
    const mina = (await summary(servant).expect(200)).body.items[0];
    expect(mina).toMatchObject({
      person_ref: '5512',
      complete_days_7d: 3,
      needs_encouragement: true,
    });
  });

  it('day.closed updates the summary', async () => {
    const yesterday = addDays(today, -1);
    await app
      .get(UnitOfWork)
      .run({ tenantId: CHURCH_ID, profileId: ids['5512'] }, () =>
        app
          .get(Outbox)
          .publish(DayClosed, { profile_id: ids['5512']!, day: yesterday, complete: true }),
      );
    await deliverAll();
    await expect(stored((tx) => tx.dailySummary.findFirstOrThrow())).resolves.toMatchObject({
      day: dayToDate(yesterday),
      closed: true,
      complete: true,
      marked: false,
    });
  });

  it('a cohort outside the assignments is 403, an unknown one 404', async () => {
    const other = await servantSession(app, 'uid-901', '901');
    expect((await summary(other).expect(403)).body.error.code).toBe('forbidden');
    await http(app)
      .get(`/v1/cohorts/${randomUUID()}/summary`)
      .set('Authorization', other)
      .expect(404);
    const guardian = await signedInAccount(app, owner);
    await summary(guardian.bearer).expect(403); // no supervision scope
  });

  it('answers with a fixed number of queries, whatever the number of members', async () => {
    const priest = await servantSession(app, 'uid-902', '902');
    let queries = 0;
    app.get(PrismaService).onQuery(() => (queries += 1));
    const count = async () => {
      queries = 0;
      const res = await summary(priest).expect(200);
      return { members: res.body.items.length as number, queries };
    };
    const small = await count();
    for (let i = 0; i < 37; i++) {
      const ref = `extra-${i}`;
      await integrationPut(app, `people/${ref}`, personBody({ updated_at: AT, phones: {} })).expect(
        200,
      );
      await integrationPut(app, `assignments/m-${ref}`, {
        kind: 'membership',
        person_ref: ref,
        cohort_ref: 'class-4a',
        updated_at: AT,
      }).expect(200);
    }
    const large = await count();
    expect(small.members).toBe(3);
    expect(large.members).toBe(40);
    expect(small.queries).toBeGreaterThan(0); // the counter counts
    expect(large.queries).toBe(small.queries);
  });
});
