import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { verify } from '../../src/modules/integration/domain/core-events';
import { ServantPushes } from '../../src/modules/integration/application/servant-pushes';
import { LevelUp } from '../../src/modules/progress';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { Outbox } from '../../src/platform/outbox/outbox';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { FakeChurchAdmin } from './fake-church-admin';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const SECRET = 'qa-church-admin-events-secret-0123456789';
const PARISH_SECRET = 'qa-parish-webhook-secret-0123456789abcdef';
type Person = { bearer: string; profileId: string };

/**
 * QA scenario C-4: every message the Core sends Church Admin's coreEvents function
 * (docs/church-admin-events.md, design section 12), as the function receives them: signed,
 * one webhook_delivery row each, for the right people only. A Church Admin person and a
 * profile written in the app (core:) live the same week; only the first may reach Church Admin.
 */
describe('QA C-4 messages from the Core to Church Admin', () => {
  const church = new FakeChurchAdmin();
  const parish = new FakeChurchAdmin();
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let class4a: string;
  let servant: string;
  let priest: string;

  beforeAll(async () => {
    await church.start();
    await parish.start();
    process.env.CHURCH_ADMIN_EVENTS_URL = church.url;
    process.env.CHURCH_ADMIN_EVENTS_SECRET = SECRET;
    owner = ownerClient();
    await owner.clientApp.deleteMany({ where: { key: 'qa-parish-app' } });
    await owner.clientApp.create({
      data: {
        key: 'qa-parish-app',
        name: 'A QA external project',
        firebaseProjectId: 'demo-qa-parish',
        scopes: [],
        accountCreation: 'provisioned',
        webhookUrl: parish.url,
        webhookSecret: PARISH_SECRET,
        webhookEvents: ['level.up'],
      },
    });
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
      personBody({
        name: 'بولا عماد فوزي',
        birth_date: '2015-09-09',
        family_ref: 'fam-4',
        phones: { father: ['01066666666'] },
      }),
    );
    for (const [ref, name] of [
      ['900', 'بيشوي سمير حنا'],
      ['901', 'مرقس فادي سليم'],
      ['950', 'أبونا يوحنا فايز'],
    ]) {
      await put(
        `people/${ref}`,
        personBody({ name, study_year: null, family_ref: null, phones: {} }),
      );
    }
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
      permissions: ['view', 'set_rule'],
    });
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-5b',
      permissions: ['view'],
    });
    await put('assignments/a-950', { kind: 'priest', person_ref: '950' });
    class4a = (
      await stored((tx) => tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-4a' } }))
    ).id;
    servant = await servantSession(app, 'uid-900', '900');
    await servantSession(app, 'uid-901', '901');
    priest = await servantSession(app, 'uid-950', '950');
    await deliverAll();
    church.received.length = 0;
    church.statuses = [];
    parish.received.length = 0;
  });

  afterAll(async () => {
    delete process.env.CHURCH_ADMIN_EVENTS_URL;
    delete process.env.CHURCH_ADMIN_EVENTS_SECRET;
    await owner.clientApp.deleteMany({ where: { key: 'qa-parish-app' } });
    await app.close();
    await owner.$disconnect();
    await church.stop();
    await parish.stop();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  async function deliverAll() {
    for (let i = 0; i < 6; i++) await app.get(OutboxWorker).drain(500);
  }
  const ofType = (type: string) => church.envelopes().filter((e) => e.type === type);
  const pushes = (code?: string) =>
    ofType('push.send').filter((e) => !code || e.data.code === code);
  async function join(entry: object): Promise<Person & { outcome: string }> {
    const guardian = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...entry })
      .expect(200);
    await deliverAll();
    return { bearer: guardian.bearer, profileId: res.body.profile_id, outcome: res.body.outcome };
  }
  async function katrine() {
    const invite = await http(app)
      .post(`/v1/cohorts/${class4a}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const k = await join({
      invite: invite.body.token,
      name: 'كاترين فادي لطيف',
      birth_date: '2016-03-03',
      phone: '01223456789',
      gender: 'female',
      study_year: 4,
      // Below the church's minimum year for an own account: her mother fills the form.
      role: 'guardian',
    });
    expect(k.outcome).toBe('linked');
    return k;
  }
  const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };
  const BOLA = { name: 'بولا عماد فوزي', birth_date: '2015-09-09', phone: '01066666666' };
  const recordInApp = (p: Person, kind: string, date: string) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/sacraments`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), kind, date })
      .expect(200);
  const listOf = async (path: string) =>
    (await http(app).get(path).set('Authorization', servant).expect(200)).body.items as {
      id: string;
    }[];

  it("a makhdoum's first days reach Church Admin: linked, his sacraments, nothing sent back", async () => {
    const mina = await join(MINA);
    expect(mina.outcome).toBe('linked');
    expect(ofType('person.linked').map((e) => e.data)).toEqual([{ person_ref: '5512' }]);
    // Signed as docs/church-admin-events.md says, with the id in the header too.
    const [got] = church.received;
    const ts = Number(got!.headers['x-core-timestamp']);
    expect(
      verify(got!.body, ts, String(got!.headers['x-core-signature']), SECRET, new Date()),
    ).toBe(true);
    const env = JSON.parse(got!.body) as { id: string };
    expect(got!.headers['x-core-event-id']).toBe(env.id);
    expect(env.id).toMatch(/^evt_/);

    await recordInApp(mina, 'communion', addDays(today, -1));
    await recordInApp(mina, 'confession', today);
    await deliverAll();
    expect(ofType('sacrament.recorded').map((e) => e.data)).toEqual([
      { person_ref: '5512', kind: 'communion', date: addDays(today, -1) },
      { person_ref: '5512', kind: 'confession', date: today },
    ]);
    // A date from Church Admin is never sent back to it.
    await integrationPut(app, 'people/5512/sacraments', {
      sacraments: [{ kind: 'communion', date: addDays(today, -8) }],
    }).expect(200);
    await deliverAll();
    expect(ofType('sacrament.recorded')).toHaveLength(2);

    const rows = await stored((tx) =>
      tx.webhookDelivery.findMany({ orderBy: { createdAt: 'asc' } }),
    );
    expect(rows.map((r) => [r.type, r.status, r.attempts])).toEqual([
      ['person.linked', 'delivered', 1],
      ['sacrament.recorded', 'delivered', 1],
      ['sacrament.recorded', 'delivered', 1],
    ]);
  });

  it('a profile written in the app (core:) sends Church Admin nothing: no link, no edit, no sacrament', async () => {
    const k = await katrine();
    expect(ofType('person.linked')).toEqual([]);
    await http(app)
      .post(`/v1/profiles/${k.profileId}/edit-requests`)
      .set('Authorization', k.bearer)
      .send({ op_id: randomUUID(), changes: { name: 'كاترين فادي لطيف جرجس' } })
      .expect(200);
    await deliverAll();
    const [request] = await listOf(`/v1/cohorts/${class4a}/edit-requests`);
    await http(app)
      .post(`/v1/edit-requests/${request!.id}/approve`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    await deliverAll();
    expect(ofType('person.update_requested')).toEqual([]);

    // Design section 7 (S-080): "nothing is sent to Church Admin about it". Church Admin has
    // no record with a core: ref to write the date on.
    await recordInApp(k, 'communion', today);
    await deliverAll();
    expect(ofType('sacrament.recorded')).toEqual([]);
    await expect(
      stored((tx) => tx.webhookDelivery.count({ where: { type: 'sacrament.recorded' } })),
    ).resolves.toBe(0);
  });

  it('an external project gets level.up only for people synced from Church Admin, not core: ones', async () => {
    const k = await katrine();
    await app.get(UnitOfWork).run({ tenantId: CHURCH_ID, profileId: k.profileId }, async () => {
      await app.get(Outbox).publish(LevelUp, {
        profile_id: k.profileId,
        level: 1,
        part: 2,
        from_level: 1,
        from_part: 1,
      });
    });
    await deliverAll();
    // docs/church-admin-events.md, external projects: "Only people synced from Church Admin
    // (with a person_ref) produce these events."
    expect(parish.envelopes()).toEqual([]);
  });

  it('person.unlinked: when the servant rejects the only link, and when the data is deleted', async () => {
    const impostor = await join(BOLA);
    expect(impostor.outcome).toBe('linked');
    const [request] = await listOf(`/v1/cohorts/${class4a}/link-requests`);
    await http(app)
      .post(`/v1/link-requests/${request!.id}/reject`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    await deliverAll();
    expect(ofType('person.unlinked').map((e) => e.data)).toEqual([{ person_ref: '5513' }]);

    // Mina's guardian deletes his data: nobody opens the profile any more (S-075), so the
    // person is no longer "activated" in Church Admin.
    const mina = await join(MINA);
    await http(app)
      .delete(`/v1/profiles/${mina.profileId}/data`)
      .set('Authorization', mina.bearer)
      .send({ op_id: randomUUID(), confirm: 'مينا' })
      .expect(200);
    await deliverAll();
    const picker = await http(app)
      .get('/v1/profiles')
      .set('Authorization', mina.bearer)
      .expect(200);
    expect(picker.body.items).toEqual([]);
    expect(ofType('person.unlinked').map((e) => e.data)).toEqual([
      { person_ref: '5513' },
      { person_ref: '5512' },
    ]);
  });

  it("pushes to servants: link and edit requests, a servant's own notebook, the Sunday digest", async () => {
    // A pending link request in class 4a: its servant only (not class 5b's, not the priest).
    await join({ ...MINA, phone: '01299999999' });
    expect(pushes('coreLinkRequest')).toEqual([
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
    // Another within the hour: no second push.
    await join({ ...BOLA, phone: '01288888888' });
    expect(pushes('coreLinkRequest')).toHaveLength(1);

    // An edit request: the class's servants are told.
    const mina = await join(MINA);
    expect(mina.outcome).toBe('linked');
    await http(app)
      .post(`/v1/profiles/${mina.profileId}/edit-requests`)
      .set('Authorization', mina.bearer)
      .send({ op_id: randomUUID(), changes: { study_year: 5 } })
      .expect(200);
    await deliverAll();
    expect(pushes('coreEditRequest')).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({
          recipients: { uids: ['uid-900'] },
          code: 'coreEditRequest',
          params: { cohort_id: class4a },
        }),
      }),
    ]);

    // The priest changes the servant's own rule: the notification of his notebook reaches
    // him in Church Admin, with the code the app opens the rule screen by.
    await http(app)
      .put('/v1/people/900/rule')
      .set('Authorization', priest)
      .send({
        op_id: randomUUID(),
        effective_date: today,
        weekdays: Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          items: [{ key: 'bible', target: 3 }],
        })),
      })
      .expect(200);
    await deliverAll();
    const own = pushes('coreRuleChanged');
    expect(own).toHaveLength(1);
    expect(own[0]!.data).toMatchObject({
      recipients: { uids: ['uid-900'] },
      title: expect.any(String),
      body: expect.any(String),
      params: { profile_id: expect.any(String), inbox_item_id: expect.any(String) },
    });

    // The Sunday digest: Mina is linked and quiet, so the class 4a servant gets "1".
    church.received.length = 0;
    const sent = await app.get(ServantPushes).sundayDigest(new Date());
    await deliverAll();
    expect(sent).toBe(1);
    expect(pushes('coreFollowUp').map((e) => e.data.recipients)).toEqual([{ uids: ['uid-900'] }]);
    expect(pushes('coreFollowUp')[0]!.data.body).toBe('1 في فصولك محتاجين تشجيع');
    // Names of makhdoumeen never appear in a push text.
    for (const e of ofType('push.send')) {
      expect(`${String(e.data.title)} ${String(e.data.body)}`).not.toMatch(/مينا|بولا/);
    }
  });

  it('a delivery Church Admin refuses is recorded and retried with the same id', async () => {
    church.statuses = [500];
    await join(MINA);
    const row = await stored((tx) =>
      tx.webhookDelivery.findFirstOrThrow({ where: { type: 'person.linked' } }),
    );
    expect(row).toMatchObject({ status: 'pending', attempts: 1 });
    const attempts = await stored((tx) =>
      tx.webhookAttempt.findMany({ where: { deliveryId: row.id } }),
    );
    expect(attempts.map((a) => a.httpStatus)).toEqual([500]);
    // The next attempt waits for its backoff; once due, it goes with the same id.
    await stored((tx) =>
      tx.outbox.updateMany({
        where: { status: 'pending' },
        data: { nextAttemptAt: new Date(Date.now() - 1000) },
      }),
    );
    await deliverAll();
    const ids = ofType('person.linked').map((e) => e.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    await expect(
      stored((tx) => tx.webhookDelivery.findUniqueOrThrow({ where: { id: row.id } })),
    ).resolves.toMatchObject({ status: 'delivered', attempts: 2 });
  });
});
