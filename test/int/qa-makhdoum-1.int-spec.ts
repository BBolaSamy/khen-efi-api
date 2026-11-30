import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday, nextNayrouz } from '../../src/platform/time/day';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, MAKHDOUM_PROJECT, signedIn } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';

/**
 * QA, the makhdoum app from its first use: signing in, the Core session, joining from a class
 * link (a new profile and a Church Admin person continued), the profile picker, the account
 * screen, a PIN, devices, a guardian with several children and sibling suggestions.
 */
describe('QA makhdoum app: first use', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class10: string;
  let class4: string;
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
    await clearEmulator(MAKHDOUM_PROJECT);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(200);
    await put('cohorts/svc-1', { name: 'خدمة مار جرجس', kind: 'service' });
    await put('cohorts/class-10', {
      name: 'أولى ثانوي بنين',
      kind: 'class',
      study_year: 10,
      parent_ref: 'svc-1',
    });
    await put('cohorts/class-4', {
      name: 'رابعة ابتدائي',
      kind: 'class',
      study_year: 4,
      parent_ref: 'svc-1',
    });
    // Two brothers in Church Admin, family fam-7, the father's number known.
    await put('people/7001', {
      ...personBody({
        name: 'يوسف ماهر عزيز',
        birth_date: '2016-02-10',
        study_year: 4,
        family_ref: 'fam-7',
        phones: { self: [], father: ['01011112222'], mother: [] },
      }),
    });
    await put('people/7002', {
      ...personBody({
        name: 'كيرلس ماهر عزيز',
        birth_date: '2010-06-01',
        study_year: 10,
        family_ref: 'fam-7',
        phones: { self: ['01233334444'], father: ['01011112222'], mother: [] },
      }),
    });
    await put('people/900', personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }));
    await put('assignments/m-7001', {
      kind: 'membership',
      person_ref: '7001',
      cohort_ref: 'class-4',
    });
    await put('assignments/m-7002', {
      kind: 'membership',
      person_ref: '7002',
      cohort_ref: 'class-10',
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-10',
      permissions: ['view', 'set_rule'],
    });
    await put('assignments/a-900-4', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4',
      permissions: ['view'],
    });
    const cohortId = async (ref: string) =>
      (
        await asSystem(owner, CHURCH_ID, (tx) =>
          tx.cohort.findFirstOrThrow({ where: { externalRef: ref } }),
        )
      ).id;
    class10 = await cohortId('class-10');
    class4 = await cohortId('class-4');
    servant = await servantSession(app, 'uid-900', '900');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  /** Signs in on the makhdoum app the real way: an emulator ID token, exchanged. */
  async function signIn(uid: string) {
    const idToken = await signedIn(MAKHDOUM_PROJECT, uid);
    const res = await http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: idToken, client_app: 'makhdoum-app' })
      .expect(200);
    return {
      bearer: `Bearer ${res.body.access_token as string}`,
      refresh: res.body.refresh_token as string,
      accountId: res.body.account_id as string,
      body: res.body as Record<string, unknown>,
    };
  }

  async function invite(cohortId: string): Promise<string> {
    const res = await http(app)
      .post(`/v1/cohorts/${cohortId}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    return res.body.token as string;
  }

  const join = (bearer: string, body: object) =>
    http(app)
      .post('/v1/profiles/join')
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), ...body });

  const profiles = (bearer: string) =>
    http(app).get('/v1/profiles').set('Authorization', bearer).expect(200);

  /** A teenager not in Church Admin, writing his own profile. */
  const ABANOUB = {
    name: 'أبانوب رأفت شكري',
    birth_date: '2010-09-20',
    phone: '01155556666',
    gender: 'male',
    study_year: 10,
    father_phone: '01277778888',
  };

  it('a teenager signs in, writes his profile from the class link and sees it at once', async () => {
    const me = await signIn('uid-abanoub');
    expect(me.body).toMatchObject({ token_type: 'Bearer', expires_in: 900 });
    expect((await profiles(me.bearer)).body.items).toEqual([]);

    const joined = await join(me.bearer, { invite: await invite(class10), ...ABANOUB }).expect(200);
    expect(joined.body).toMatchObject({ outcome: 'linked', choices: null });
    const profileId = joined.body.profile_id as string;
    await app.get(OutboxWorker).drain(200);

    const list = await profiles(me.bearer);
    expect(list.body.items).toEqual([
      {
        id: profileId,
        display_name: ABANOUB.name,
        stage: 'secondary',
        role: 'self',
        program_id: expect.any(String),
        features: expect.arrayContaining(['notebook', 'library', 'leaderboard']),
        pin_protected: false,
      },
    ]);

    // «بياناتي»: his facts, his class and its servant, and when he moves up.
    const about = await http(app)
      .get(`/v1/profiles/${profileId}/about`)
      .set('Authorization', me.bearer)
      .expect(200);
    expect(about.body).toEqual({
      display_name: ABANOUB.name,
      gender: 'male',
      study_year: 10,
      next_study_year: 11,
      moves_up_on: nextNayrouz(today),
      church: expect.any(String),
      classes: [{ id: class10, name: 'أولى ثانوي بنين' }],
      servants: ['بيشوي سمير حنا'],
      // Set by the person (S-087): nothing yet.
      deacon: null,
      married: null,
      marriage_date: null,
      photo_url: null,
      photo_updated_at: null,
    });

    // His request is already approved, nothing waits for the servant.
    const mine = await http(app)
      .get('/v1/profiles/join-requests')
      .set('Authorization', me.bearer)
      .expect(200);
    expect(mine.body.items).toEqual([
      expect.objectContaining({ state: 'approved', source: 'written', profile_id: profileId }),
    ]);

    // He got the link notification in his inbox.
    const inbox = await http(app)
      .get(`/v1/profiles/${profileId}/inbox`)
      .set('Authorization', me.bearer)
      .expect(200);
    expect(inbox.body.items.map((i: { kind: string }) => i.kind)).toEqual(['link']);
  });

  it('the session: refresh rotates, a reused refresh token ends the session, sign-in again works', async () => {
    const me = await signIn('uid-abanoub');
    const first = await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: me.refresh })
      .expect(200);
    expect(first.body.refresh_token).not.toBe(me.refresh);
    expect(first.body.account_id).toBe(me.accountId);
    const second = await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: first.body.refresh_token })
      .expect(200);

    // The old one comes back (a stolen copy): the whole session ends, the newest one too.
    const reused = await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: me.refresh })
      .expect(401);
    expect(reused.body.error.code).toBe('unauthenticated');
    await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: second.body.refresh_token })
      .expect(401);

    // Signing in again gives the same account.
    const again = await signIn('uid-abanoub');
    expect(again.accountId).toBe(me.accountId);
    await profiles(again.bearer);

    // A Church Admin session cannot use the makhdoum app's routes for devices.
    await http(app)
      .post('/v1/devices')
      .set('Authorization', servant)
      .send({ op_id: randomUUID(), push_token: 'x'.repeat(40), platform: 'android' })
      .expect(403);
  });

  it('devices: registered after sign-in, the same token twice is one device, removed at sign-out', async () => {
    const me = await signIn('uid-abanoub');
    const token = `fcm-${'a'.repeat(60)}`;
    const reg = await http(app)
      .post('/v1/devices')
      .set('Authorization', me.bearer)
      .send({ op_id: randomUUID(), push_token: token, platform: 'android' })
      .expect(200);
    const again = await http(app)
      .post('/v1/devices')
      .set('Authorization', me.bearer)
      .send({ op_id: randomUUID(), push_token: token, platform: 'android' })
      .expect(200);
    expect(again.body.id).toBe(reg.body.id);
    await http(app)
      .delete(`/v1/devices/${reg.body.id}`)
      .set('Authorization', me.bearer)
      .expect(204);
    await expect(owner.device.count()).resolves.toBe(0);
  });

  it('a PIN: the other phone of the same account is locked out until it unlocks; the unlock survives a refresh', async () => {
    const phoneA = await signIn('uid-abanoub');
    const joined = await join(phoneA.bearer, {
      invite: await invite(class10),
      ...ABANOUB,
    }).expect(200);
    const profileId = joined.body.profile_id as string;
    await http(app)
      .put(`/v1/profiles/${profileId}/pin`)
      .set('Authorization', phoneA.bearer)
      .send({ op_id: randomUUID(), pin: '2468' })
      .expect(200, { pin_protected: true });

    const phoneB = await signIn('uid-abanoub');
    const picker = await profiles(phoneB.bearer);
    expect(picker.body.items[0]).toMatchObject({ id: profileId, pin_protected: true });
    for (const path of ['days/' + today, 'progress', 'about', 'inbox', 'medals']) {
      const refused = await http(app)
        .get(`/v1/profiles/${profileId}/${path}`)
        .set('Authorization', phoneB.bearer)
        .expect(403);
      expect(refused.body.error.code).toBe('profile_locked');
    }
    const wrong = await http(app)
      .post(`/v1/profiles/${profileId}/unlock`)
      .set('Authorization', phoneB.bearer)
      .send({ pin: '1357' })
      .expect(403);
    expect(wrong.body.error.details).toEqual({ tries_before_lock: 2 });
    await http(app)
      .post(`/v1/profiles/${profileId}/unlock`)
      .set('Authorization', phoneB.bearer)
      .send({ pin: '2468' })
      .expect(200);
    await http(app)
      .get(`/v1/profiles/${profileId}/days/${today}`)
      .set('Authorization', phoneB.bearer)
      .expect(200);

    // Fifteen minutes later phone B refreshes: the same session, still unlocked.
    const renewed = await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: phoneB.refresh })
      .expect(200);
    await http(app)
      .get(`/v1/profiles/${profileId}/days/${today}`)
      .set('Authorization', `Bearer ${renewed.body.access_token as string}`)
      .expect(200);
  });

  it('a written profile continues the Church Admin person on a strong match nobody opens', async () => {
    // Kirollos (7002) is in Church Admin; he writes his own profile from his class link.
    const me = await signIn('uid-kirollos');
    const res = await join(me.bearer, {
      invite: await invite(class10),
      name: 'كيرلس ماهر عزيز',
      birth_date: '2010-06-01',
      phone: '01233334444',
      gender: 'male',
      study_year: 10,
    }).expect(200);
    const held = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findFirstOrThrow({ where: { personRef: '7002' } }),
    );
    expect(res.body).toMatchObject({ outcome: 'linked', profile_id: held.id });
    expect((await profiles(me.bearer)).body.items).toEqual([
      expect.objectContaining({ id: held.id, role: 'self', stage: 'secondary' }),
    ]);
  });

  it('role and the minimum school year: a primary child cannot be his own account, a guardian links him', async () => {
    const kid = await signIn('uid-kid');
    const written = {
      name: 'مارك رامي فوزي',
      birth_date: '2017-01-05',
      phone: '01099990000',
      gender: 'male',
      study_year: 4,
    };
    // Written profiles default to self: refused below sixth primary.
    const refused = await join(kid.bearer, { invite: await invite(class4), ...written }).expect(
      422,
    );
    expect(refused.body.error.details.fields[0].field).toBe('role');
    // The same form sent as his guardian opens at once.
    const mother = await signIn('uid-mother');
    const ok = await join(mother.bearer, {
      invite: await invite(class4),
      ...written,
      role: 'guardian',
    }).expect(200);
    expect(ok.body.outcome).toBe('linked');
    expect((await profiles(mother.bearer)).body.items).toEqual([
      expect.objectContaining({ display_name: written.name, role: 'guardian', stage: 'primary' }),
    ]);
    // Sixth primary is the default minimum: a sixth-primary pupil may be his own account.
    const sixth = await signIn('uid-sixth');
    await join(sixth.bearer, {
      invite: await invite(class4),
      ...written,
      name: 'مينا رامي فوزي',
      phone: '01099990001',
      study_year: 6,
    }).expect(200);
  });

  it('a guardian types his child with his own number: linked at once though a brother shares the number', async () => {
    // Youssef's data exactly (name, birth date, the father's number). His brother Kirollos has
    // the same father's number and the same father and grandfather, but another birth date
    // and first name: the phone and the birth date decide, so Youssef is the one candidate.
    const father = await signIn('uid-father');
    const first = await join(father.bearer, {
      name: 'يوسف ماهر عزيز',
      birth_date: '2016-02-10',
      phone: '01011112222',
    }).expect(200);
    const youssef = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '7001' } }),
      )
    ).id;
    expect(first.body).toMatchObject({ outcome: 'linked', profile_id: youssef });
  });

  it('a guardian with several children: the first child from the class link, then the sibling suggestion', async () => {
    const father = await signIn('uid-father');
    const first = await join(father.bearer, {
      invite: await invite(class4),
      name: 'يوسف ماهر عزيز',
      birth_date: '2016-02-10',
      phone: '01011112222',
    }).expect(200);
    const youssef = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '7001' } }),
      )
    ).id;
    expect(first.body).toMatchObject({ outcome: 'linked', profile_id: youssef });

    const suggestions = await http(app)
      .get('/v1/profiles/suggestions')
      .set('Authorization', father.bearer)
      .expect(200);
    const kirollos = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '7002' } }),
      )
    ).id;
    expect(suggestions.body.items).toEqual([
      { id: kirollos, first_name: 'كيرلس', sibling_of: youssef },
    ]);
    const accepted = await http(app)
      .post(`/v1/profiles/suggestions/${kirollos}/accept`)
      .set('Authorization', father.bearer)
      .send({ op_id: randomUUID() })
      .expect(200);
    expect(accepted.body).toMatchObject({ outcome: 'linked', profile_id: kirollos });
    const list = await profiles(father.bearer);
    expect(list.body.items.map((p: { id: string; role: string }) => [p.id, p.role]).sort()).toEqual(
      [
        [youssef, 'guardian'],
        [kirollos, 'guardian'],
      ].sort(),
    );

    // Each profile is apart: Youssef's notebook does not show Kirollos's marks.
    await http(app)
      .post(`/v1/profiles/${kirollos}/days/${today}/marks`)
      .set('Authorization', father.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 2 })
      .expect(200);
    const yDay = await http(app)
      .get(`/v1/profiles/${youssef}/days/${today}`)
      .set('Authorization', father.bearer)
      .expect(200);
    expect(yDay.body.items.find((i: { key: string }) => i.key === 'bible').value).toBe(0);
    // And nobody else's account can open them.
    const stranger = await signIn('uid-stranger');
    await http(app)
      .get(`/v1/profiles/${kirollos}/days/${today}`)
      .set('Authorization', stranger.bearer)
      .expect(403);
  });

  it('a written profile refuses a birth date in the future, as the edit form does', async () => {
    const me = await signIn('uid-abanoub');
    const res = await join(me.bearer, {
      invite: await invite(class10),
      ...ABANOUB,
      birth_date: '2030-01-01',
    }).expect(422);
    expect(res.body.error.details.fields[0].field).toBe('birth_date');
  });

  it('a written profile needs the full name (three or four names), not a single word', async () => {
    const me = await signIn('uid-abanoub');
    const res = await join(me.bearer, {
      invite: await invite(class10),
      ...ABANOUB,
      name: 'أبانوب',
    }).expect(422);
    expect(res.body.error.details.fields[0].field).toBe('name');
  });

  it('a servant who is also a parent opens his own notebook in the makhdoum app with a claim code', async () => {
    const servantProfile = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '900' } }),
      )
    ).id;
    const code = await http(app)
      .post(`/v1/profiles/${servantProfile}/claim-code`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const parent = await signIn('uid-parent-servant');
    const claimed = await http(app)
      .post('/v1/profiles/claim')
      .set('Authorization', parent.bearer)
      .send({ op_id: randomUUID(), code: code.body.code })
      .expect(200);
    expect(claimed.body).toMatchObject({ profile_id: servantProfile });
    const list = await profiles(parent.bearer);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: servantProfile, stage: 'servant', role: 'self' }),
    ]);
    // His servant profile has no points board tab.
    expect(list.body.items[0].features).not.toContain('leaderboard');
  });
});
