import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-064 encouragement from the servant', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class4a: string;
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
      'people/900',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
    );
    await put(
      'people/903',
      personBody({ name: 'جورج نبيل عزيز', study_year: null, family_ref: null, phones: {} }),
    );
    for (const ref of ['5512', '5513']) {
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
      permissions: ['view'],
    });
    await put('assignments/a-903', {
      kind: 'servant',
      person_ref: '903',
      cohort_ref: 'class-5b',
      permissions: ['view'],
    });
    const guardian = await signedInAccount(app, owner);
    mina = (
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
    ).body.profile_id;
    class4a = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-4a' } }),
      )
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const encourage = (bearer: string, body: object) =>
    http(app)
      .post(`/v1/cohorts/${class4a}/encourage`)
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), ...body });
  const deliverAll = async () => {
    for (let i = 0; i < 5; i++) await app.get(OutboxWorker).drain(200);
  };
  const inbox = () =>
    stored((tx) => tx.inboxItem.findMany({ where: { profileId: mina, kind: 'encouragement' } }));

  it('sends to the named members, signed with the servant’s name; skips and reports the others', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await encourage(servant, {
      person_refs: ['5512', '5513', '9999'],
      text: 'وحشتنا يا بطل، مستنيينك',
    }).expect(200);
    expect(res.body).toEqual({
      sent: ['5512'],
      skipped: [
        { person_ref: '5513', reason: 'not_linked' },
        { person_ref: '9999', reason: 'outside_assignment' },
      ],
    });
    await deliverAll();
    const items = await inbox();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'مينا',
      body: 'مينا، وحشتنا يا بطل، مستنيينك — بيشوي سمير حنا',
    });
    // `from` is reserved in FCM: with it the push fails for every device.
    expect(items[0]!.data).toEqual({ servant_name: 'بيشوي سمير حنا' });
    await expect(
      stored((tx) => tx.outbox.count({ where: { type: 'notification.push' } })),
    ).resolves.toBe(2); // link + this
  });

  it("all who need it, with the stage's template; the same op_id once", async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const opId = randomUUID();
    const res = await encourage(servant, {
      op_id: opId,
      all_needing: true,
      template: 'encouragement',
    }).expect(200);
    expect(res.body).toEqual({ sent: ['5512'], skipped: [] }); // linked and quiet; 5513 is not linked
    await encourage(servant, { op_id: opId, all_needing: true }).expect(200);
    await deliverAll();
    const items = await inbox();
    expect(items).toHaveLength(1);
    expect(items[0]!.body).toBe('مينا، خادمك بيشجعك: كمل يا بطل — بيشوي سمير حنا');
  });

  it('limits the text and the sends per day, and refuses another class', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    await encourage(servant, { person_refs: ['5512'], text: 'ا'.repeat(201) }).expect(422);
    await encourage(servant, { person_refs: ['5512'], all_needing: true }).expect(422);
    await encourage(servant, {}).expect(422);
    for (let i = 0; i < 5; i++) await encourage(servant, { person_refs: ['5512'] }).expect(200);
    expect((await encourage(servant, { person_refs: ['5512'] }).expect(429)).body.error.code).toBe(
      'rate_limited',
    );
    const other = await servantSession(app, 'uid-903', '903');
    await encourage(other, { person_refs: ['5512'] }).expect(403);
  });
});
