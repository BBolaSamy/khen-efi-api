import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createApp } from '../../src/bootstrap';
import { ServantPushes } from '../../src/modules/integration';
import { LevelUp } from '../../src/modules/progress';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { Outbox } from '../../src/platform/outbox/outbox';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { FakeChurchAdmin } from './fake-church-admin';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-061 push to servants through Church Admin', () => {
  const church = new FakeChurchAdmin();
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    await church.start();
    process.env.CHURCH_ADMIN_EVENTS_URL = church.url;
    process.env.CHURCH_ADMIN_EVENTS_SECRET = 'servant-pushes-secret-0123456789abcdef';
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object, status = 200) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(status);
    await put('cohorts/class-4a', { name: 'رابعة', kind: 'class', study_year: 4 });
    await put('cohorts/class-5b', { name: 'خامسة', kind: 'class', study_year: 5 });
    await put('people/5512', personBody());
    await put(
      'people/5513',
      personBody({ name: 'بولا عادل فهيم', birth_date: '2015-06-01', phones: {} }),
    );
    for (const ref of ['900', '901']) {
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      );
      await put(`users/uid-${ref}`, { person_ref: ref, state: 'approved' });
    }
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    await put('assignments/m-5513', {
      kind: 'membership',
      person_ref: '5513',
      cohort_ref: 'class-4a',
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view'],
    });
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-5b',
      permissions: ['view'],
    });
    await deliverAll();
    church.received.length = 0;
  });

  afterAll(async () => {
    delete process.env.CHURCH_ADMIN_EVENTS_URL;
    delete process.env.CHURCH_ADMIN_EVENTS_SECRET;
    await app.close();
    await owner.$disconnect();
    await church.stop();
  });

  async function deliverAll() {
    for (let i = 0; i < 5; i++) await app.get(OutboxWorker).drain(200);
  }
  const pushes = () => church.envelopes().filter((e) => e.type === 'push.send');
  const join = async (entry: object) => {
    const guardian = await signedInAccount(app, owner);
    await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...entry })
      .expect(200);
    return guardian;
  };

  it('a new pending link request tells the cohort servants, at most once an hour per cohort', async () => {
    await join({ name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01299999999' }); // medium
    await deliverAll();
    const class4a = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-4a' } }),
      )
    ).id;
    expect(pushes()).toEqual([
      expect.objectContaining({
        data: {
          recipients: { uids: ['uid-900'] },
          title: 'طلبات ربط',
          body: 'فيه طلب ربط جديد في فصلك',
          code: 'coreLinkRequest',
          params: { cohort_id: class4a },
        },
      }),
    ]);
    await join({ name: 'بولا عادل فهيم', birth_date: '2015-06-01', phone: '01288888888' }); // medium again
    await deliverAll();
    expect(pushes()).toHaveLength(1);
  });

  it('the Sunday digest tells each servant how many need encouragement, without names', async () => {
    await join({ name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' }); // linked, quiet
    await deliverAll();
    church.received.length = 0;
    const sent = await app.get(ServantPushes).sundayDigest(new Date());
    await deliverAll();
    expect(sent).toBe(1); // 901 has nobody to encourage: no push
    expect(pushes()).toEqual([
      expect.objectContaining({
        data: {
          recipients: { uids: ['uid-900'] },
          title: 'متابعة الفصل',
          body: '1 في فصولك محتاجين تشجيع',
          code: 'coreFollowUp',
          params: { count: 1 },
        },
      }),
    ]);
    expect(JSON.stringify(pushes())).not.toContain('مينا');
  });

  it("a servant's own notebook notifications go through Church Admin", async () => {
    const servantProfile = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '900' } }),
      )
    ).id;
    await app
      .get(UnitOfWork)
      .run({ tenantId: CHURCH_ID, profileId: servantProfile }, () =>
        app
          .get(Outbox)
          .publish(LevelUp, {
            profile_id: servantProfile,
            level: 2,
            part: 1,
            from_level: 1,
            from_part: 3,
          }),
      );
    await deliverAll();
    expect(pushes()).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({
          recipients: { uids: ['uid-900'] },
          code: 'coreLevelUp',
          title: 'بيشوي',
        }),
      }),
    ]);
  });

  it('the payload documentation states senderUID and the type rule', () => {
    const doc = readFileSync('docs/church-admin-events.md', 'utf8');
    expect(doc).toContain('**Add `senderUID`**');
    expect(doc).toContain("**Do not set a new value in the push's `type`**");
  });
});
