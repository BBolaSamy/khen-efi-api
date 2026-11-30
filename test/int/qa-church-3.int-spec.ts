import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view';
type Person = { bearer: string; profileId: string };

/**
 * QA scenario C-3: the servant's side of linking, edit requests, the library and the points
 * board. A mixed class of second prep with a boys' servant and a girls' servant (both
 * limited by gender, as Church Admin assigns them), a servant of another class and the priest.
 * Docs: design sections 7 and 9, docs/api/README.md (Church Admin), assumptions 94-103,
 * 167-179, 185-189, docs/app-design-gap.md (S-082, S-083, S-086).
 */
describe('QA C-3 link requests, edit requests, the library and the board from Church Admin', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let class8: string;
  let boys: string;
  let girls: string;
  let other: string;
  let priest: string;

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
    await put('cohorts/class-8', { name: 'تانية إعدادي', kind: 'class', study_year: 8 });
    await put('cohorts/class-9', { name: 'تالتة إعدادي', kind: 'class', study_year: 9 });
    // Mina (boy, class 8).
    await put('people/5512', personBody({ study_year: 8 }));
    await put(
      'people/5513',
      personBody({
        name: 'مارينا سامح عزيز',
        gender: 'female',
        birth_date: '2014-05-05',
        study_year: 8,
        family_ref: 'fam-3',
        phones: { mother: ['01155555555'] },
      }),
    );
    await put(
      'people/5530',
      personBody({
        name: 'بولا عماد فوزي',
        birth_date: '2014-09-09',
        study_year: 8,
        family_ref: 'fam-4',
        phones: { father: ['01066666666'] },
      }),
    );
    for (const [ref, name] of [
      ['800', 'سامي كمال عوض'],
      ['900', 'بيشوي سمير حنا'],
      ['901', 'مرقس فادي سليم'],
      ['904', 'جورج مجدي لبيب'],
      ['950', 'أبونا يوحنا فايز'],
    ]) {
      await put(
        `people/${ref}`,
        personBody({ name, study_year: null, family_ref: null, phones: {} }),
      );
    }
    for (const ref of ['5512', '5513', '5530']) {
      await put(`assignments/m-${ref}`, {
        kind: 'membership',
        person_ref: ref,
        cohort_ref: 'class-8',
      });
    }
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      scope: { gender: 'male', study_year: null },
      permissions: ['view', 'set_rule'],
    });
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-8',
      scope: { gender: 'female', study_year: null },
      permissions: ['view', 'set_rule'],
    });
    await put('assignments/a-904', {
      kind: 'servant',
      person_ref: '904',
      cohort_ref: 'class-9',
      permissions: ['view', 'set_rule'],
    });
    await put('assignments/a-950', { kind: 'priest', person_ref: '950' });
    await put('users/uid-800', { person_ref: '800', state: 'approved', admin: true });
    class8 = await cohortId('class-8');
    boys = await servantSession(app, 'uid-900', '900');
    girls = await servantSession(app, 'uid-901', '901');
    other = await servantSession(app, 'uid-904', '904');
    priest = await servantSession(app, 'uid-950', '950');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  async function cohortId(ref: string) {
    return (await stored((tx) => tx.cohort.findFirstOrThrow({ where: { externalRef: ref } }))).id;
  }
  async function deliverAll() {
    for (let i = 0; i < 5; i++) await app.get(OutboxWorker).drain(500);
  }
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
  async function written(entry: object, by: string, cohort: string) {
    const invite = await http(app)
      .post(`/v1/cohorts/${cohort}/invite`)
      .set('Authorization', by)
      .send({ op_id: randomUUID() })
      .expect(200);
    return join({ invite: invite.body.token, ...entry });
  }
  const mark = (p: Person, item: string, value: number) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/days/${today}/marks`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), item, value })
      .expect(200);
  const get = (bearer: string, path: string) => http(app).get(path).set('Authorization', bearer);
  const post = (bearer: string, path: string, body: object = {}) =>
    http(app)
      .post(path)
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), ...body });
  const memberRow = async (bearer: string, cohort: string, ref: string) =>
    (
      (await get(bearer, `/v1/cohorts/${cohort}/summary`).expect(200)).body.items as {
        person_ref: string;
      }[]
    ).find((i) => i.person_ref === ref);
  async function dashboard() {
    const res = await http(app)
      .post('/v1/auth/exchange')
      .send({
        id_token: await signedIn(CHURCH_ADMIN_PROJECT, 'uid-800'),
        client_app: 'core-admin',
      })
      .expect(200);
    return `Bearer ${res.body.access_token as string}`;
  }
  /** A namesake of Mina born the same day, in class 9 (another family). */
  async function namesake() {
    await integrationPut(
      app,
      'people/5540',
      personBody({ study_year: 9, family_ref: 'fam-9', phones: { father: ['01277777777'] } }),
    ).expect(200);
    await integrationPut(app, 'assignments/m-5540', {
      kind: 'membership',
      person_ref: '5540',
      cohort_ref: 'class-9',
      updated_at: AT,
    }).expect(200);
  }
  const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };
  const MARINA = { name: 'مارينا سامح عزيز', birth_date: '2014-05-05', phone: '01155555555' };
  const BOLA = { name: 'بولا عماد فوزي', birth_date: '2014-09-09', phone: '01066666666' };

  it('a pending request with two namesakes: the class 8 servant cannot link the class 9 one', async () => {
    await namesake();
    // The guardian types a number Church Admin does not hold: two medium candidates, one in
    // each class, so the request waits for a servant.
    const g = await join({ ...MINA, phone: '01099999999' });
    expect(g.outcome).toBe('pending');
    const listed = await get(boys, `/v1/cohorts/${class8}/link-requests`).expect(200);
    expect(listed.body.items).toHaveLength(1);
    const request = listed.body.items[0];
    expect(request).toMatchObject({ state: 'pending', tier: 'medium', source: 'join' });
    expect(request.typed).toEqual({ name: 'مينا عادل فهيم', birth_date: '2015-03-14' });
    // The servant of class 8 links the guardian to the namesake of class 9, whom he does not
    // follow (design section 7: "the class servant reviews"; section 9: his assignment).
    await get(boys, '/v1/people/5540/summary').expect(403);
    const across = await post(boys, `/v1/link-requests/${request.id}/approve`, {
      person_ref: '5540',
    });
    expect(across.status).toBe(403);
    await expect(
      stored((tx) => tx.accountProfile.count({ where: { profile: { personRef: '5540' } } })),
    ).resolves.toBe(0);
  });

  it('pending, provisional and approve-all, from a class invite, as a servant reviews them', async () => {
    await namesake();
    // Without a choice among two candidates the approval is refused (422).
    const g = await join({ ...MINA, phone: '01099999999' });
    const id = (await get(boys, `/v1/cohorts/${class8}/link-requests`).expect(200)).body.items[0]
      .id;
    const unsure = await post(boys, `/v1/link-requests/${id}/approve`).expect(422);
    expect(unsure.body.error.details.fields[0].field).toBe('person_ref');
    const approved = await post(boys, `/v1/link-requests/${id}/approve`, {
      person_ref: '5512',
    }).expect(200);
    expect(approved.body.state).toBe('approved');
    // Rejecting what was approved is a conflict; approving again changes nothing.
    await post(boys, `/v1/link-requests/${id}/reject`).expect(409);
    await post(boys, `/v1/link-requests/${id}/approve`, { person_ref: '5512' }).expect(200);
    await deliverAll();
    const picker = await get(g.bearer, '/v1/profiles').expect(200);
    expect(picker.body.items).toEqual([
      expect.objectContaining({ display_name: 'مينا عادل فهيم' }),
    ]);

    // From a class invite of class 8, Bola's father is linked at once (provisional, high).
    const invite = await post(boys, `/v1/cohorts/${class8}/invite`).expect(200);
    expect(new Date(invite.body.expires_at).getTime() - Date.now()).toBeGreaterThan(
      29 * 86_400_000,
    );
    const bola = await join({ invite: invite.body.token, ...BOLA });
    expect(bola.outcome).toBe('linked');
    const provisional = (await get(boys, `/v1/cohorts/${class8}/link-requests`).expect(200)).body
      .items;
    expect(provisional).toEqual([
      expect.objectContaining({
        state: 'provisional',
        tier: 'high',
        held: [expect.objectContaining({ person_ref: '5530', phone_matches: 'father' })],
      }),
    ]);
    const all = await post(boys, `/v1/cohorts/${class8}/link-requests/approve-all`).expect(200);
    expect(all.body).toEqual({ approved: 1 });
    expect((await get(boys, `/v1/cohorts/${class8}/link-requests`).expect(200)).body.items).toEqual(
      [],
    );

    // A servant of another class cannot invite to class 8 or review it.
    await post(other, `/v1/cohorts/${class8}/invite`).expect(403);
    await get(other, `/v1/cohorts/${class8}/link-requests`).expect(403);
  });

  it("a rejected provisional link takes its marks away from the servant's class list too", async () => {
    // Someone who is not Bola's father links him (the typed number is never verified) and
    // marks a complete day.
    const impostor = await join(BOLA);
    expect(impostor.outcome).toBe('linked');
    await mark(impostor, 'prayer_prime', 1);
    await mark(impostor, 'prayer_compline', 1);
    await mark(impostor, 'bible', 2);
    await deliverAll();
    expect(await memberRow(boys, class8, '5530')).toMatchObject({
      linked: true,
      marked_today: true,
      complete_days_7d: 1,
    });

    const id = (await get(boys, `/v1/cohorts/${class8}/link-requests`).expect(200)).body.items[0]
      .id;
    await post(boys, `/v1/link-requests/${id}/reject`).expect(200);
    await deliverAll();
    // Design section 7: "the link is removed and the marks of that period are deleted". The
    // notebook agrees: nothing was marked today.
    const days = await get(boys, `/v1/people/5530/days?from=${today}&to=${today}`).expect(200);
    expect(days.body.items).toEqual([{ day: today, complete: false, marked: false }]);
    // So must the class list.
    expect(await memberRow(boys, class8, '5530')).toMatchObject({
      linked: false,
      marked_today: false,
      complete_days_7d: 0,
      streak: 0,
    });

    // The real father links him afterwards: his summary starts clean.
    await join(BOLA);
    const fresh = await get(boys, '/v1/people/5530/summary').expect(200);
    expect(fresh.body).toMatchObject({
      linked: true,
      streak: 0,
      complete_days_7d: 0,
      complete_days_30d: 0,
    });
  });

  it('a mark taken back to 0 is not "marked today" in the class list, as in the notebook', async () => {
    const mina = await join(MINA);
    await mark(mina, 'prayer_prime', 1);
    await mark(mina, 'prayer_prime', 0); // a slip of the finger, taken back
    await deliverAll();
    const days = await get(boys, `/v1/people/5512/days?from=${today}&to=${today}`).expect(200);
    expect(days.body.items).toEqual([{ day: today, complete: false, marked: false }]);
    expect(await memberRow(boys, class8, '5512')).toMatchObject({
      marked_today: false,
      streak: 0,
    });
  });

  it('edit requests: a core profile changes at once, a Church Admin one is sent to Church Admin', async () => {
    const marina = await join(MARINA);
    expect(marina.outcome).toBe('linked');
    const katrine = await written(
      {
        name: 'كاترين فادي لطيف',
        birth_date: '2013-03-03',
        phone: '01223456789',
        gender: 'female',
        study_year: 8,
      },
      girls,
      class8,
    );
    expect(katrine.outcome).toBe('linked');
    const ask = (p: Person, changes: object) =>
      post(p.bearer, `/v1/profiles/${p.profileId}/edit-requests`, { changes }).expect(200);
    await ask(marina, { father_phone: '01012121212' });
    await ask(katrine, { name: 'كاترين فادي لطيف جرجس' });
    await deliverAll();

    const list = await get(girls, `/v1/cohorts/${class8}/edit-requests`).expect(200);
    const byName = Object.fromEntries(
      (list.body.items as { display_name: string; id: string; person_ref: string }[]).map((r) => [
        r.display_name,
        r,
      ]),
    );
    expect(Object.keys(byName).sort()).toEqual(['كاترين فادي لطيف', 'مارينا سامح عزيز'].sort());
    expect(byName['كاترين فادي لطيف']!.person_ref).toMatch(/^core:/);
    const marinaReq = byName['مارينا سامح عزيز']!.id;
    const katrineReq = byName['كاترين فادي لطيف']!.id;

    // The servant of another class may not decide.
    await post(other, `/v1/edit-requests/${marinaReq}/approve`).expect(403);

    const k = await post(girls, `/v1/edit-requests/${katrineReq}/approve`).expect(200);
    expect(k.body).toMatchObject({ state: 'approved', applied_in: 'core' });
    const renamed = await stored((tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: katrine.profileId } }),
    );
    expect(renamed.displayName).toBe('كاترين فادي لطيف جرجس');

    const m = await post(girls, `/v1/edit-requests/${marinaReq}/approve`).expect(200);
    expect(m.body).toMatchObject({ state: 'approved', applied_in: 'church_admin' });
    // A Church Admin person is not changed in the Core: Church Admin is told.
    await deliverAll();
    const sent = await stored((tx) =>
      tx.webhookDelivery.findMany({ where: { type: 'person.update_requested' } }),
    );
    expect(sent).toHaveLength(1);
    expect((sent[0]!.envelope as { data: unknown }).data).toEqual({
      person_ref: '5513',
      request_id: marinaReq,
      changes: { father_phone: '+201012121212' },
    });
    // Rejecting what was approved is a conflict.
    await post(girls, `/v1/edit-requests/${marinaReq}/reject`).expect(409);

    // A second request, rejected with a reason the person sees.
    await ask(marina, { study_year: 9 });
    const second = (await get(girls, `/v1/cohorts/${class8}/edit-requests`).expect(200)).body
      .items[0];
    const rejected = await post(girls, `/v1/edit-requests/${second.id}/reject`, {
      reason: 'السنة الدراسية صحيحة',
    }).expect(200);
    expect(rejected.body).toMatchObject({ state: 'rejected', reason: 'السنة الدراسية صحيحة' });
    const mine = await get(marina.bearer, `/v1/profiles/${marina.profileId}/edit-requests`).expect(
      200,
    );
    expect(mine.body.items[0]).toMatchObject({
      state: 'rejected',
      reason: 'السنة الدراسية صحيحة',
    });
    // Every list read is in access_log.
    await expect(
      stored((tx) =>
        tx.accessLog.count({ where: { what: 'edit_request', profileId: marina.profileId } }),
      ),
    ).resolves.toBe(2);
  });

  it("edit requests stay within the servant's scope: the boys' servant neither reads nor decides a girl's", async () => {
    const marina = await join(MARINA);
    await post(marina.bearer, `/v1/profiles/${marina.profileId}/edit-requests`, {
      changes: { mother_phone: '01133333333' },
    }).expect(200);
    // The boys' servant does not follow Marina (design section 9: the scope of his
    // assignment); her request carries her phone numbers and birth date.
    await get(boys, '/v1/people/5513/summary').expect(403);
    const list = await get(boys, `/v1/cohorts/${class8}/edit-requests`).expect(200);
    expect(list.body.items).toEqual([]);
    const id = (await get(girls, `/v1/cohorts/${class8}/edit-requests`).expect(200)).body.items[0]
      .id;
    await post(boys, `/v1/edit-requests/${id}/approve`).expect(403);
  });

  it("link requests stay within the servant's scope: the boys' servant does not review a girl's link", async () => {
    // Marina's mother links her at once (provisional, high): her class servant reviews it.
    const marina = await join(MARINA);
    expect(marina.outcome).toBe('linked');
    const girlsList = await get(girls, `/v1/cohorts/${class8}/link-requests`).expect(200);
    expect(girlsList.body.items).toHaveLength(1);
    // The boys' servant follows no girl of the class (design section 9), so he neither sees
    // what her mother typed next to what Church Admin holds, nor confirms the link.
    await get(boys, '/v1/people/5513/summary').expect(403);
    const boysList = await get(boys, `/v1/cohorts/${class8}/link-requests`).expect(200);
    expect(boysList.body.items).toEqual([]);
    const all = await post(boys, `/v1/cohorts/${class8}/link-requests/approve-all`).expect(200);
    expect(all.body).toEqual({ approved: 0 });
    await post(boys, `/v1/link-requests/${girlsList.body.items[0].id}/approve`).expect(403);
  });

  it('the library: the priest adds and removes, every servant sees counts, readers by stage', async () => {
    const mina = await join(MINA);
    const add = (bearer: string, body: object) =>
      post(bearer, '/v1/library/books', { title: 'بستان الرهبان', drive_url: DRIVE, ...body });
    await add(boys, {}).expect(403);
    const book = await add(priest, {
      pages: 120,
      notify: true,
      notify_text: 'كتاب للصوم',
    }).expect(200);
    expect(book.body).toMatchObject({
      title: 'بستان الرهبان',
      stages: [],
      opened_count: 0,
      finished_count: 0,
    });
    const secondary = await add(priest, { title: 'سفر الأمثال', stages: ['secondary'] }).expect(
      200,
    );
    await deliverAll();

    // Mina (prep) sees the whole-church book only, new, and is told of it.
    const shelf = await get(mina.bearer, `/v1/profiles/${mina.profileId}/library`).expect(200);
    expect(shelf.body.items).toEqual([
      expect.objectContaining({ id: book.body.id, fresh: true, opened: false, finished: false }),
    ]);
    const told = (await get(mina.bearer, `/v1/profiles/${mina.profileId}/inbox`).expect(200)).body
      .items;
    expect(told).toContainEqual(
      expect.objectContaining({ kind: 'library', body: 'مينا، كتاب للصوم' }),
    );
    const read = (id: string, body: object = {}) =>
      post(mina.bearer, `/v1/profiles/${mina.profileId}/library/${id}/reading`, body);
    await read(secondary.body.id).expect(404);

    // He opens it, reaches page 30, finishes it. Servants see counts, never names.
    await read(book.body.id).expect(200);
    await read(book.body.id, { page: 30 }).expect(200);
    await read(book.body.id, { page: 121 }).expect(422);
    const finished = await read(book.body.id, { finished: true }).expect(200);
    expect(finished.body).toMatchObject({ opened: true, finished: true, page: 30, fresh: false });
    const list = await get(other, '/v1/library/books').expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: secondary.body.id, opened_count: 0, finished_count: 0 }),
      expect.objectContaining({ id: book.body.id, opened_count: 1, finished_count: 1 }),
    ]);
    expect(JSON.stringify(list.body)).not.toContain('مينا');

    // Removed: gone from every shelf and list; removing again changes nothing.
    const del = (bearer: string) =>
      http(app).delete(`/v1/library/books/${book.body.id}`).set('Authorization', bearer);
    await del(boys).expect(403);
    await del(priest).expect(204);
    await del(priest).expect(204);
    expect(
      (await get(mina.bearer, `/v1/profiles/${mina.profileId}/library`).expect(200)).body.items,
    ).toEqual([]);
    expect(
      (await get(boys, '/v1/library/books').expect(200)).body.items.map(
        (b: { id: string }) => b.id,
      ),
    ).toEqual([secondary.body.id]);
  });

  it("the servants' board: the years of the people he follows; person_ref only on those he follows", async () => {
    const mina = await join(MINA);
    const marina = await join(MARINA);
    await mark(mina, 'prayer_prime', 1);
    await mark(marina, 'prayer_prime', 1);
    await mark(marina, 'prayer_compline', 1);
    await deliverAll();

    const board = await get(boys, '/v1/leaderboard?study_year=8&period=year').expect(200);
    expect(board.body.study_years).toEqual([8]);
    const rows = board.body.items as {
      name: string;
      points: number;
      rank: number;
      person_ref: string | null;
    }[];
    expect(rows.map((r) => [r.name, r.points, r.rank])).toEqual([
      ['مارينا سامح', 2, 1],
      ['مينا عادل', 1, 2],
    ]);
    // He follows Mina, not Marina (his assignment is the boys of the class), so only Mina's
    // row opens «صفحة المخدوم» and only Mina's read is logged (assumption 189).
    expect(Object.fromEntries(rows.map((r) => [r.name, r.person_ref]))).toEqual({
      'مارينا سامح': null,
      'مينا عادل': '5512',
    });
    await expect(
      stored((tx) =>
        tx.accessLog.count({ where: { what: 'leaderboard', profileId: marina.profileId } }),
      ),
    ).resolves.toBe(0);
    // A year he follows nobody in: 403. The priest opens every year.
    await get(boys, '/v1/leaderboard?study_year=9').expect(403);
    const priestBoard = await get(priest, '/v1/leaderboard?study_year=8').expect(200);
    expect(
      priestBoard.body.items.every((r: { person_ref: string | null }) => r.person_ref !== null),
    ).toBe(true);
  });

  it('a board switched off from the dashboard is shown neither to the makhdoum nor to his servants', async () => {
    const mina = await join(MINA);
    await mark(mina, 'prayer_prime', 1);
    await deliverAll();
    await get(boys, '/v1/leaderboard?study_year=8').expect(200);
    const admin = await dashboard();
    await http(app)
      .put('/v1/admin/church/features/leaderboard')
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), enabled: false })
      .expect(200);
    const own = await get(mina.bearer, `/v1/profiles/${mina.profileId}/leaderboard`).expect(403);
    expect(own.body.error.code).toBe('feature_disabled');
    // Design section 10: "A feature that is off ... is shown neither to the makhdoum nor to
    // the service's servants."
    const servants = await get(boys, '/v1/leaderboard?study_year=8');
    expect(servants.status).toBe(403);
    expect(servants.body.error?.code).toBe('feature_disabled');
  });

  it('a library switched off for the church is not shown to the servants either', async () => {
    const admin = await dashboard();
    await post(priest, '/v1/library/books', { title: 'بستان الرهبان', drive_url: DRIVE }).expect(
      200,
    );
    await http(app)
      .put('/v1/admin/church/features/library')
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), enabled: false })
      .expect(200);
    const mina = await join(MINA);
    await get(mina.bearer, `/v1/profiles/${mina.profileId}/library`).expect(403);
    const servants = await get(boys, '/v1/library/books');
    expect(servants.status).toBe(403);
    expect(servants.body.error?.code).toBe('feature_disabled');
  });
});
