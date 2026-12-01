import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const NAMES: Record<string, string> = {
  '900': 'بيشوي سمير حنا',
  '901': 'مارك فايز داود',
  '902': 'القس يوحنا فايز',
  '904': 'أبانوب رامي نصر',
  '905': 'كاترين سامح لبيب',
};

describe('S-065 servants follow-up', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let service: string;
  const bearers: Record<string, string> = {};

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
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
    await put('people/5512', personBody());
    for (const [ref, name] of Object.entries(NAMES)) {
      await put(
        `people/${ref}`,
        personBody({ name, study_year: null, family_ref: null, phones: {} }),
      );
    }
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view'],
    });
    await put('assignments/a-905', {
      kind: 'servant',
      person_ref: '905',
      cohort_ref: 'class-4a',
      permissions: ['view'],
    });
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'svc-primary',
      permissions: ['follow_servants'],
    });
    await put('assignments/a-904', {
      kind: 'servant',
      person_ref: '904',
      cohort_ref: 'svc-primary',
      permissions: ['view'],
    });
    await put('assignments/a-902', { kind: 'priest', person_ref: '902' });
    for (const ref of Object.keys(NAMES))
      bearers[ref] = await servantSession(app, `uid-${ref}`, ref);
    service = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'svc-primary' } }),
      )
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const get = (who: string, path: string) =>
    http(app).get(path).set('Authorization', bearers[who]!);
  const servantsCohort = () => `servants-${service}`;

  it('GET /v1/cohorts gives the leader and the priest a cohort of the service’s servants', async () => {
    const leader = (await get('901', '/v1/cohorts').expect(200)).body.items;
    expect(leader).toEqual([
      {
        id: servantsCohort(),
        ref: 'svc-primary:servants',
        name: 'خدام ابتدائي',
        kind: 'servants',
        parent_ref: 'svc-primary',
        study_year: null,
        deleted: false,
        updated_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      },
    ]);
    const priest = (await get('902', '/v1/cohorts').expect(200)).body.items;
    expect(priest.map((c: { id: string }) => c.id)).toContain(servantsCohort());
    const noLeader = (await get('904', '/v1/cohorts').expect(200)).body.items;
    expect(noLeader.map((c: { kind: string }) => c.kind)).not.toContain('servants');
  });

  it('the same summary works for servants', async () => {
    const res = await get('901', `/v1/cohorts/${servantsCohort()}/summary`).expect(200);
    expect(res.body.items.map((m: { person_ref: string }) => m.person_ref)).toEqual([
      '900',
      '904',
      '905',
    ]);
    expect(res.body.items[0]).toEqual({
      person_ref: '900',
      linked: true,
      marked_today: false,
      complete_days_7d: 0,
      streak: 0,
      level: 1,
      part: 1,
      needs_encouragement: true,
      tree_thirst_state: 'none',
      last_communion: null,
    });
    await get('902', `/v1/cohorts/${servantsCohort()}/summary`).expect(200);
  });

  it('the person endpoints work for a servant, with the same privacy', async () => {
    const res = await get('901', '/v1/people/900/summary').expect(200);
    expect(Object.keys(res.body).sort()).toEqual([
      'complete_days_30d',
      'complete_days_7d',
      'contact',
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
    ]);
    expect(res.body.stage).toBe('servant');
    await get('901', '/v1/people/5512/summary').expect(403); // follow_servants opens servants only
  });

  it('a service leader without follow_servants gets 403', async () => {
    await get('904', `/v1/cohorts/${servantsCohort()}/summary`).expect(403);
    await get('904', '/v1/people/900/summary').expect(403);
  });

  it('a servant sees the priest and the leader in "who follows me"', async () => {
    const own = (await get('900', '/v1/profiles').expect(200)).body.items[0].id as string;
    const res = await get('900', `/v1/profiles/${own}/followers`).expect(200);
    expect(res.body.items.map((f: { name: string; role: string }) => [f.name, f.role])).toEqual([
      ['القس يوحنا فايز', 'priest'],
      ['مارك فايز داود', 'service_leader'],
    ]);
  });
});
