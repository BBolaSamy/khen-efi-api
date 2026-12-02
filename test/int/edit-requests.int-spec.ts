import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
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
/** A girl who is not in Church Admin: her profile is written in the app (core:). */
const KATRINE = {
  name: 'كاترين فادي لطيف',
  birth_date: '2013-03-03',
  phone: '01223456789',
  gender: 'female',
  study_year: 8,
  mother_phone: '0100 987 6543',
};
/** Mina, who continues Church Admin's person 5512. */
const MINA = {
  name: 'مينا عادل فهيم',
  birth_date: '2015-03-14',
  phone: '01012345678',
  gender: 'male',
  study_year: 8,
};

/**
 * S-083 edit requests (owner, 27 November 2026): a person asks to change their data, the
 * class servant decides in Church Admin. A profile written in the app changes in the Core at
 * once; a Church Admin person's change is sent to Church Admin, whose sync brings it back.
 */
describe('S-083 edit requests', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class8: string;
  let servant: string;
  let other: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) => integrationPut(app, path, body).expect(200);
    for (const [ref, year] of [
      ['class-8', 8],
      ['class-9', 9],
    ] as const) {
      await put(`cohorts/${ref}`, { name: ref, kind: 'class', study_year: year, updated_at: AT });
    }
    await put('people/5512', personBody({ study_year: 8 }));
    for (const ref of ['900', '901']) {
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }),
      );
    }
    const assign = (ref: string, body: object) =>
      put(`assignments/${ref}`, { updated_at: AT, ...body });
    await assign('m-5512', { kind: 'membership', person_ref: '5512', cohort_ref: 'class-8' });
    await assign('a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      permissions: ['view'],
    });
    await assign('a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-9',
      permissions: ['view'],
    });
    class8 = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-8' } }),
      )
    ).id;
    servant = await servantSession(app, 'uid-900', '900');
    other = await servantSession(app, 'uid-901', '901');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  async function join(entry: object) {
    const invite = await http(app)
      .post(`/v1/cohorts/${class8}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const me = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', me.bearer)
      .send({ op_id: randomUUID(), invite: invite.body.token, ...entry })
      .expect(200);
    await app.get(OutboxWorker).drain(200);
    return { bearer: me.bearer, profileId: res.body.profile_id as string };
  }

  const ask = (p: { bearer: string; profileId: string }, body: object) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/edit-requests`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), ...body });
  const list = (by = servant) =>
    http(app).get(`/v1/cohorts/${class8}/edit-requests`).set('Authorization', by);
  const decide = (id: string, how: 'approve' | 'reject', body: object = {}, by = servant) =>
    http(app)
      .post(`/v1/edit-requests/${id}/${how}`)
      .set('Authorization', by)
      .send({ op_id: randomUUID(), ...body });

  it('a profile written in the app changes in the Core at once, and the person is told', async () => {
    const k = await join(KATRINE);
    const asked = await ask(k, {
      changes: { name: 'كاترين فادي لطيف جرجس', study_year: 9, birth_date: '2013-03-03' },
      note: 'اسمي ناقص',
    }).expect(200);
    expect(asked.body).toMatchObject({
      state: 'pending',
      // The birth date did not change, so it is not asked for.
      changes: { name: 'كاترين فادي لطيف جرجس', study_year: 9 },
      current: {
        name: 'كاترين فادي لطيف',
        birth_date: '2013-03-03',
        gender: 'female',
        study_year: 8,
        phone: '+201223456789',
        father_phone: null,
        mother_phone: '+201009876543',
      },
      note: 'اسمي ناقص',
      applied_in: null,
    });

    const waiting = await list().expect(200);
    expect(waiting.body.items).toEqual([
      expect.objectContaining({
        id: asked.body.id,
        person_ref: expect.stringMatching(/^core:/),
        display_name: 'كاترين فادي لطيف',
        changes: { name: 'كاترين فادي لطيف جرجس', study_year: 9 },
      }),
    ]);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.accessLog.count({ where: { profileId: k.profileId, what: 'edit_request' } }),
      ),
    ).resolves.toBe(1);

    const approved = await decide(asked.body.id, 'approve').expect(200);
    expect(approved.body).toMatchObject({ state: 'approved', applied_in: 'core' });
    const about = await http(app)
      .get(`/v1/profiles/${k.profileId}/about`)
      .set('Authorization', k.bearer)
      .expect(200);
    expect(about.body).toMatchObject({ display_name: 'كاترين فادي لطيف جرجس', study_year: 9 });

    await app.get(OutboxWorker).drain(200);
    const inbox = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.inboxItem.findMany({ where: { profileId: k.profileId, kind: 'edit_request' } }),
    );
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({
      body: 'كاترين، في رد على طلب تعديل بياناتك',
      data: { request_id: asked.body.id, state: 'approved' },
    });
    // The class servants were told of the request in Church Admin.
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.webhookDelivery.count({
          where: {
            type: 'push.send',
            envelope: { path: ['data', 'code'], equals: 'coreEditRequest' },
          },
        }),
      ),
    ).resolves.toBe(1);
    const mine = await http(app)
      .get(`/v1/profiles/${k.profileId}/edit-requests`)
      .set('Authorization', k.bearer)
      .expect(200);
    expect(mine.body.items).toEqual([
      expect.objectContaining({ state: 'approved', applied_in: 'core' }),
    ]);
  });

  it("a Church Admin person's change goes to Church Admin; the Core keeps its record", async () => {
    const m = await join(MINA);
    const asked = await ask(m, { changes: { study_year: 9, father_phone: '01112345678' } }).expect(
      200,
    );
    // Church Admin's numbers are kept as HMAC only: the Core cannot show them.
    expect(asked.body.current).toMatchObject({ study_year: 8, father_phone: null });
    const approved = await decide(asked.body.id, 'approve').expect(200);
    expect(approved.body).toMatchObject({ applied_in: 'church_admin', person_ref: '5512' });
    await app.get(OutboxWorker).drain(200);
    const sent = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.webhookDelivery.findFirstOrThrow({ where: { type: 'person.update_requested' } }),
    );
    // S-109: the Firebase uid of the servant who approved (Church Admin's developer, 2 Dec 2026).
    expect((sent.envelope as { data: unknown }).data).toEqual({
      person_ref: '5512',
      request_id: asked.body.id,
      approved_by_uid: 'uid-900',
      changes: { study_year: 9, father_phone: '+201112345678' },
    });
    const held = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: m.profileId } }),
    );
    expect(held.studyYear).toBe(8);
  });

  it('refuses nothing to change, a bad field, and a second waiting request; op_id repeats', async () => {
    const k = await join(KATRINE);
    const same = await ask(k, { changes: { name: KATRINE.name } }).expect(422);
    expect(same.body.error.details.fields[0].field).toBe('changes');
    const bad = await ask(k, { changes: { phone: '12345', name: 'Katrine' } }).expect(422);
    expect(bad.body.error.details.fields.map((f: { field: string }) => f.field)).toEqual([
      'changes.name',
      'changes.phone',
    ]);
    await ask(k, { changes: { nickname: 'كاتي' } }).expect(422);
    const opId = randomUUID();
    const first = await ask(k, { op_id: opId, changes: { study_year: 9 } }).expect(200);
    const again = await ask(k, { op_id: opId, changes: { study_year: 10 } }).expect(200);
    expect(again.body.id).toBe(first.body.id);
    await ask(k, { changes: { study_year: 10 } }).expect(409);
  });

  it('a servant of another class may not decide; a rejection carries its reason', async () => {
    const k = await join(KATRINE);
    const asked = await ask(k, { changes: { study_year: 9 } }).expect(200);
    await decide(asked.body.id, 'approve', {}, other).expect(403);
    const others = await http(app)
      .get(`/v1/cohorts/${class8}/edit-requests`)
      .set('Authorization', other)
      .expect(403);
    expect(others.body.error.code).toBe('forbidden');
    await decide(randomUUID(), 'approve').expect(404);

    const rejected = await decide(asked.body.id, 'reject', { reason: 'كلمني الأول' }).expect(200);
    expect(rejected.body).toMatchObject({ state: 'rejected', reason: 'كلمني الأول' });
    await decide(asked.body.id, 'reject').expect(200);
    await decide(asked.body.id, 'approve').expect(409);
    const mine = await http(app)
      .get(`/v1/profiles/${k.profileId}/edit-requests`)
      .set('Authorization', k.bearer)
      .expect(200);
    expect(mine.body.items[0]).toMatchObject({ state: 'rejected', reason: 'كلمني الأول' });
    expect((await list().expect(200)).body.items).toEqual([]);
    // Nothing changed.
    const held = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: k.profileId } }),
    );
    expect(held.studyYear).toBe(8);
  });

  it('the person withdraws a waiting request, then may ask again', async () => {
    const k = await join(KATRINE);
    const asked = await ask(k, { changes: { study_year: 9 } }).expect(200);
    const withdraw = () =>
      http(app)
        .post(`/v1/profiles/${k.profileId}/edit-requests/${asked.body.id}/withdraw`)
        .set('Authorization', k.bearer)
        .send({ op_id: randomUUID() });
    expect((await withdraw().expect(200)).body.state).toBe('withdrawn');
    await withdraw().expect(200);
    await decide(asked.body.id, 'approve').expect(409);
    await ask(k, { changes: { study_year: 9 } }).expect(200);
    // Another person's request is not this profile's.
    const m = await join(MINA);
    await http(app)
      .post(`/v1/profiles/${m.profileId}/edit-requests/${asked.body.id}/withdraw`)
      .set('Authorization', m.bearer)
      .send({ op_id: randomUUID() })
      .expect(404);
  });
});
