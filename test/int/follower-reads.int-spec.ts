import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

/** Every key a follower may ever see, at every depth. Anything else fails the test. */
const SUMMARY_KEYS = [
  'complete_days_30d',
  'complete_days_7d',
  // Optional ways to reach the person (owner, 27 November 2026): never their writings.
  'contact',
  'contact.birth_date',
  'contact.father_phone',
  'contact.mother_phone',
  'contact.phone',
  'last_communion',
  'last_confession',
  'level',
  'linked',
  'longest_streak',
  'medals',
  'needs_encouragement',
  'part',
  'person_ref',
  'stage',
  'streak',
  'tree',
  'tree.stage',
  'tree.thirst_level',
  'tree.thirst_state',
  'tree.thirsty',
];
const DAY_KEYS = [
  'complete',
  'day',
  'editable',
  'items',
  'items.core',
  'items.key',
  'items.target',
  'items.type',
  'items.value',
  'progress',
  'progress.complete_days',
  'progress.days_needed',
  'progress.level',
  'progress.longest_streak',
  'progress.part',
  'progress.streak',
  'progress.tree',
  'progress.tree.branches',
  'progress.tree.days_on_tree',
  'progress.tree.dead',
  'progress.tree.endures_days',
  'progress.tree.fruits',
  'progress.tree.next_stage_from',
  'progress.tree.planted_on',
  'progress.tree.shape',
  'progress.tree.shape_part',
  'progress.tree.shape_parts',
  'progress.tree.stage',
  'progress.tree.thirst',
  'progress.tree.thirst.dies_at',
  'progress.tree.thirst.hours',
  'progress.tree.thirst.level',
  'progress.tree.thirst.since',
  'progress.tree.thirst.state',
  'progress.tree.thirsty',
];

/** All key paths of a JSON value (array elements share their parent's path). */
function keyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return [...new Set(value.flatMap((v) => keyPaths(v, prefix)))];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return [path, ...keyPaths(v, path)];
  });
}

describe('S-057 a makhdoum summary and days, for a follower', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let guardian: { bearer: string };
  let mina: string;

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
    await put('cohorts/class-4a', { name: 'رابعة', kind: 'class', study_year: 4 });
    await put('cohorts/class-5b', { name: 'خامسة', kind: 'class', study_year: 5 });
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
    for (const ref of ['900', '901']) {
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

    guardian = await signedInAccount(app, owner);
    const joined = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
      })
      .expect(200);
    mina = joined.body.profile_id;
    for (const [item, value] of Object.entries({ prayer_prime: 1, prayer_compline: 1, bible: 2 })) {
      await http(app)
        .post(`/v1/profiles/${mina}/days/${today}/marks`)
        .set('Authorization', guardian.bearer)
        .send({ op_id: randomUUID(), item, value })
        .expect(200);
    }
    await http(app)
      .post(`/v1/profiles/${mina}/sacraments`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), kind: 'communion', date: addDays(today, -2) })
      .expect(200);
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const get = (bearer: string, path: string) =>
    http(app).get(`/v1/people/${path}`).set('Authorization', bearer);

  it('returns the summary of section 11, and nothing else', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await get(servant, '5512/summary').expect(200);
    expect(res.body).toEqual({
      person_ref: '5512',
      linked: true,
      stage: 'primary',
      level: 1,
      part: 1,
      streak: 1,
      longest_streak: 1,
      tree: {
        stage: expect.any(Number),
        thirsty: false,
        thirst_state: 'watered',
        thirst_level: 1,
      },
      complete_days_7d: 1,
      complete_days_30d: 1,
      medals: expect.any(Number),
      last_confession: null,
      last_communion: addDays(today, -2),
      needs_encouragement: false,
      // Church Admin keeps only HMACs of numbers: none to show for a synced person.
      contact: { birth_date: '2015-03-14', phone: null, father_phone: null, mother_phone: null },
    });
    expect(keyPaths(res.body).sort()).toEqual(SUMMARY_KEYS);
  });

  it('a person not linked yet: linked false and no progress', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await get(servant, '5513/summary').expect(200);
    expect(res.body.linked).toBe(false);
    for (const [k, v] of Object.entries(res.body)) {
      if (k !== 'person_ref' && k !== 'linked') expect({ [k]: v }).toEqual({ [k]: null });
    }
  });

  it('a day, read-only, with only the allowed fields', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await get(servant, `5512/days/${today}`).expect(200);
    expect(res.body).toMatchObject({ day: today, editable: false, complete: true });
    expect(res.body.items).toContainEqual(expect.objectContaining({ key: 'bible', value: 2 }));
    expect(keyPaths(res.body).sort()).toEqual(DAY_KEYS);
  });

  it('an unknown person is 404 person_not_synced; one outside the assignment 403', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    expect((await get(servant, 'nobody/summary').expect(404)).body.error.code).toBe(
      'person_not_synced',
    );
    await get(servant, '5514/summary').expect(403); // a girl: the assignment is boys only
    const other = await servantSession(app, 'uid-901', '901');
    await get(other, '5512/summary').expect(403);
    await get(other, `5512/days/${today}`).expect(403);
  });

  it('no route lets a follower write on someone else’s days', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await http(app)
      .post(`/v1/people/5512/days/${today}/marks`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(404);
    const spec = JSON.parse(readFileSync('openapi.json', 'utf8')) as {
      paths: Record<string, object>;
    };
    const dayRoutes = Object.entries(spec.paths).filter(([path]) =>
      path.startsWith('/v1/people/{personRef}/days'),
    );
    expect(dayRoutes.length).toBeGreaterThan(0);
    for (const [, methods] of dayRoutes) expect(Object.keys(methods)).toEqual(['get']);
    // The servant's own session cannot open the makhdoum's profile routes either.
    await http(app)
      .get(`/v1/profiles/${mina}/days/${today}`)
      .set('Authorization', servant)
      .expect(403);
  });
});
