import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { SessionService } from '../../src/modules/identity/application/session.service';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const KATRINE = {
  name: 'كاترين فادي لطيف',
  birth_date: '2013-03-03',
  phone: '01223456789',
  gender: 'female',
  study_year: 8,
};
const MINA = {
  name: 'مينا عادل فهيم',
  birth_date: '2015-03-14',
  phone: '01012345678',
  gender: 'male',
  study_year: 8,
};
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

/**
 * S-087, the owner's answers of 30 November 2026: sign-out ends the session on the server,
 * the account can be deleted, the bell has a counter, a rule set from a later date shows,
 * the person sets photo, deacon and married, and sacrament dates wait for their person.
 */
describe('S-087 what the owner asked after the scenarios', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class8: string;
  let servant: string;
  const today = cairoToday();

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
    await put('cohorts/class-8', {
      name: 'فصل مار مرقس',
      kind: 'class',
      study_year: 8,
      updated_at: AT,
    });
    await put('people/5512', personBody({ study_year: 8 }));
    await put('people/900', personBody({ name: 'مينا سامح جرجس', family_ref: null, phones: {} }));
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-8',
      updated_at: AT,
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      permissions: ['view', 'set_rule'],
      updated_at: AT,
    });
    class8 = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-8' } }),
      )
    ).id;
    servant = await servantSession(app, 'uid-900', '900');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  /** A signed-in makhdoum-app account with its refresh token. */
  async function account() {
    const accountId = (await owner.account.create({ data: {} })).id;
    const tokens = await app
      .get(UnitOfWork)
      .run({}, () => app.get(SessionService).issue(accountId, 'makhdoum-app'));
    return { accountId, bearer: `Bearer ${tokens.accessToken}`, refresh: tokens.refreshToken };
  }

  async function join(entry: object, me?: Awaited<ReturnType<typeof account>>) {
    const invite = await http(app)
      .post(`/v1/cohorts/${class8}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const who = me ?? (await account());
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', who.bearer)
      .send({ op_id: randomUUID(), invite: invite.body.token, ...entry })
      .expect(200);
    await app.get(OutboxWorker).drain(200);
    return { ...who, profileId: res.body.profile_id as string };
  }

  it('sign-out ends the session on the server and stops this install’s pushes', async () => {
    const me = await account();
    const device = await http(app)
      .post('/v1/devices')
      .set('Authorization', me.bearer)
      .send({
        op_id: randomUUID(),
        push_token: 'fcm-token-of-this-install-for-sign-out',
        platform: 'android',
      })
      .expect(200);
    const signOut = () =>
      http(app)
        .post('/v1/auth/sign-out')
        .set('Authorization', me.bearer)
        .send({ op_id: randomUUID(), device_id: device.body.id });
    await signOut().expect(204);
    await http(app).post('/v1/auth/refresh').send({ refresh_token: me.refresh }).expect(401);
    await expect(owner.device.count({ where: { accountId: me.accountId } })).resolves.toBe(0);
    await signOut().expect(204);
    await http(app).post('/v1/auth/sign-out').send({ op_id: randomUUID() }).expect(401);
  });

  it('the bell counts the unread notifications', async () => {
    const k = await join(KATRINE);
    const inbox = () =>
      http(app).get(`/v1/profiles/${k.profileId}/inbox`).set('Authorization', k.bearer).expect(200);
    const first = await inbox();
    // The link notification of the join.
    expect(first.body.unread_count).toBe(1);
    await http(app)
      .post(`/v1/profiles/${k.profileId}/inbox/${first.body.items[0].id}/read`)
      .set('Authorization', k.bearer)
      .send({ op_id: randomUUID() })
      .expect(200);
    expect((await inbox()).body.unread_count).toBe(0);
  });

  it('a rule set from a later date shows to the person and to the servant before it starts', async () => {
    const m = await join(MINA);
    const tomorrow = addDays(today, 1);
    const weekdays = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      items: [
        { key: 'prayer_prime', target: 1 },
        { key: 'prayer_compline', target: 1 },
        { key: 'bible', target: 3 },
      ],
    }));
    const set = await http(app)
      .put('/v1/people/5512/rule')
      .set('Authorization', servant)
      .send({ op_id: randomUUID(), effective_date: tomorrow, weekdays })
      .expect(200);
    expect(set.body).toMatchObject({
      source: 'program',
      upcoming: {
        source: 'personal',
        effective_date: tomorrow,
        set_by: { name: 'مينا سامح جرجس' },
      },
    });
    const own = await http(app)
      .get(`/v1/profiles/${m.profileId}/rule`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(own.body).toMatchObject({ source: 'program', effective_date: null });
    expect(own.body.upcoming).toMatchObject({
      source: 'personal',
      effective_date: tomorrow,
      set_by: { kind: 'account' },
    });
    const bible = (own.body.upcoming.weekdays[0].items as { key: string; target: number }[]).find(
      (i) => i.key === 'bible',
    );
    expect(bible?.target).toBe(3);
  });

  it('the person sets deacon, married and a photo; the account screen shows them', async () => {
    const k = await join(KATRINE);
    const facts = (body: object) =>
      http(app)
        .put(`/v1/profiles/${k.profileId}/facts`)
        .set('Authorization', k.bearer)
        .send({ op_id: randomUUID(), ...body });
    await facts({ marriage_date: '2020-05-10' }).expect(422);
    const set = await facts({ deacon: true, married: true, marriage_date: '2020-05-10' }).expect(
      200,
    );
    expect(set.body).toEqual({
      deacon: true,
      married: true,
      marriage_date: '2020-05-10',
      photo_updated_at: null,
    });
    const photo = (bytes: Buffer, type: string) =>
      http(app)
        .put(`/v1/profiles/${k.profileId}/photo?op_id=${randomUUID()}`)
        .set('Authorization', k.bearer)
        .set('Content-Type', type)
        .send(bytes);
    await photo(JPEG, 'image/png').expect(422);
    const saved = await photo(JPEG, 'image/jpeg').expect(200);
    expect(saved.body).toMatchObject({ content_type: 'image/jpeg', size: JPEG.length });
    const big = await photo(Buffer.concat([JPEG, Buffer.alloc(310 * 1024)]), 'image/jpeg').expect(
      422,
    );
    expect(big.body.error.details.fields[0].field).toBe('body');

    const got = await http(app)
      .get(`/v1/profiles/${k.profileId}/photo`)
      .set('Authorization', k.bearer)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(got.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(got.body as Buffer, JPEG)).toBe(0);

    const about = await http(app)
      .get(`/v1/profiles/${k.profileId}/about`)
      .set('Authorization', k.bearer)
      .expect(200);
    expect(about.body).toMatchObject({
      deacon: true,
      married: true,
      marriage_date: '2020-05-10',
      photo_url: `/v1/profiles/${k.profileId}/photo`,
    });
    // Nobody else reads the photo.
    const stranger = await account();
    await http(app)
      .get(`/v1/profiles/${k.profileId}/photo`)
      .set('Authorization', stranger.bearer)
      .expect(403);
    await http(app)
      .delete(`/v1/profiles/${k.profileId}/photo`)
      .set('Authorization', k.bearer)
      .expect(204);
    await http(app)
      .get(`/v1/profiles/${k.profileId}/photo`)
      .set('Authorization', k.bearer)
      .expect(404);
  });

  it('deleting the account: its own profile goes, a shared one stays, a Church Admin person is emptied', async () => {
    const k = await join(KATRINE);
    await http(app)
      .put(`/v1/profiles/${k.profileId}/facts`)
      .set('Authorization', k.bearer)
      .send({ op_id: randomUUID(), deacon: true })
      .expect(200);
    const del = (who: { bearer: string }, confirm = 'DELETE') =>
      http(app)
        .delete('/v1/account')
        .set('Authorization', who.bearer)
        .send({ op_id: randomUUID(), confirm });
    await del(k, 'delete').expect(422);
    const gone = await del(k).expect(200);
    expect(gone.body).toEqual({ profiles_deleted: 1, profiles_emptied: 0, profiles_left: 0 });
    await expect(owner.profile.count({ where: { id: k.profileId } })).resolves.toBe(0);
    await expect(owner.account.count({ where: { id: k.accountId } })).resolves.toBe(0);
    await http(app).post('/v1/auth/refresh').send({ refresh_token: k.refresh }).expect(401);

    // Mina continues Church Admin's 5512: emptied, kept in the church, Church Admin told.
    const m = await join(MINA);
    expect((await del(m).expect(200)).body).toEqual({
      profiles_deleted: 0,
      profiles_emptied: 1,
      profiles_left: 0,
    });
    const held = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: m.profileId } }),
    );
    expect(held).toMatchObject({ personRef: '5512', deacon: null });
    await expect(
      asSystem(owner, CHURCH_ID, (tx) => tx.dayLog.count({ where: { profileId: m.profileId } })),
    ).resolves.toBe(0);
    await app.get(OutboxWorker).drain(200);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.webhookDelivery.count({ where: { type: 'person.unlinked' } }),
      ),
    ).resolves.toBe(1);

    // A Church Admin session cannot delete its account here.
    await del({ bearer: servant }).expect(403);
  });

  it('a profile another account still opens keeps its data when one account is deleted', async () => {
    const m = await join(MINA);
    // A parent also opens the profile.
    const parent = await account();
    await asSystem(owner, CHURCH_ID, (tx) =>
      tx.accountProfile.create({
        data: {
          accountId: parent.accountId,
          profileId: m.profileId,
          tenantId: CHURCH_ID,
          role: 'guardian',
        },
      }),
    );
    const res = await http(app)
      .delete('/v1/account')
      .set('Authorization', m.bearer)
      .send({ op_id: randomUUID(), confirm: 'DELETE' })
      .expect(200);
    expect(res.body).toEqual({ profiles_deleted: 0, profiles_emptied: 0, profiles_left: 1 });
    await http(app)
      .get(`/v1/profiles/${m.profileId}/about`)
      .set('Authorization', parent.bearer)
      .expect(200);
  });

  it('sacrament dates for a person not synced yet wait for him, then are recorded', async () => {
    const dates = { sacraments: [{ kind: 'communion', date: addDays(today, -5) }] };
    const early = await integrationPut(app, 'people/7001/sacraments', dates).expect(202);
    expect(early.body).toEqual({ person_ref: '7001', added: 0, waiting: true });
    await integrationPut(app, 'people/7001/sacraments', {
      sacraments: [
        { kind: 'communion', date: addDays(today, -5) },
        { kind: 'confession', date: addDays(today, -9) },
      ],
    }).expect(202);
    await integrationPut(
      app,
      'people/7001',
      personBody({ name: 'يوسف ماجد رزق', family_ref: null }),
    ).expect(200);
    const profile = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findFirstOrThrow({ where: { personRef: '7001' } }),
    );
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.sacramentEvent.count({ where: { profileId: profile.id } }),
      ),
    ).resolves.toBe(2);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) => tx.pendingRecord.count({ where: { kind: 'sacraments' } })),
    ).resolves.toBe(0);
    const now = await integrationPut(app, 'people/7001/sacraments', dates).expect(200);
    expect(now.body).toEqual({ person_ref: '7001', added: 0, waiting: false });
  });
});
