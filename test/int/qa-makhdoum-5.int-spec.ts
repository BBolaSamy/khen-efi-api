import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate, lastNayrouz } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const CORE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view';

/**
 * QA, the makhdoum app: the library shelf and reading, edit requests from the person's side,
 * the points board of the school year, and deleting the profile's data, as a class of
 * secondary pupils lives them.
 */
describe('QA makhdoum app: library, edit requests, the points board, deleting data', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class10a: string;
  let class10b: string;
  let servant: string;
  let priest: string;
  const today = cairoToday();
  const monthStart = `${today.slice(0, 7)}-01`;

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
    await put('cohorts/class-10a', { name: 'أولى ثانوي أ', kind: 'class', study_year: 10 });
    await put('cohorts/class-10b', { name: 'أولى ثانوي ب', kind: 'class', study_year: 10 });
    await put('cohorts/class-9', { name: 'تالتة إعدادي', kind: 'class', study_year: 9 });
    await put('people/900', personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }));
    // A servant who is himself in first secondary in Church Admin.
    await put(
      'people/901',
      personBody({ name: 'مارك فايز داود', study_year: 10, family_ref: null, phones: {} }),
    );
    await put('people/950', personBody({ name: 'أبونا بيشوي', family_ref: null, phones: {} }));
    // A pupil of 10a in Church Admin who does not use the app.
    await put('people/7003', personBody({ name: 'جون رامز لبيب', study_year: 10 }));
    await put('assignments/m-7003', {
      kind: 'membership',
      person_ref: '7003',
      cohort_ref: 'class-10a',
    });
    for (const ref of ['class-10a', 'class-10b', 'class-9']) {
      await put(`assignments/a-900-${ref}`, {
        kind: 'servant',
        person_ref: '900',
        cohort_ref: ref,
        permissions: ['view', 'set_rule'],
      });
    }
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-9',
      permissions: ['view'],
    });
    await put('assignments/a-950', { kind: 'priest', person_ref: '950' });
    const cohortId = async (ref: string) =>
      (
        await asSystem(owner, CHURCH_ID, (tx) =>
          tx.cohort.findFirstOrThrow({ where: { externalRef: ref } }),
        )
      ).id;
    class10a = await cohortId('class-10a');
    class10b = await cohortId('class-10b');
    servant = await servantSession(app, 'uid-900', '900');
    priest = await servantSession(app, 'uid-950', '950');
    await servantSession(app, 'uid-901', '901');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const drain = () => app.get(OutboxWorker).drain(1000);

  /** A pupil writes his own profile from his class link. */
  async function pupil(
    cohortId: string,
    entry: { name: string; birth_date: string; phone: string; gender: string; study_year: number },
  ) {
    const invite = await http(app)
      .post(`/v1/cohorts/${cohortId}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const me = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', me.bearer)
      .send({ op_id: randomUUID(), invite: invite.body.token, ...entry })
      .expect(200);
    await drain();
    const profileId = res.body.profile_id as string;
    const { personRef } = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: profileId } }),
    );
    return { bearer: me.bearer, profileId, personRef: personRef! };
  }
  type Pupil = Awaited<ReturnType<typeof pupil>>;

  const abanoub = () =>
    pupil(class10a, {
      name: 'أبانوب رأفت شكري',
      birth_date: '2010-09-20',
      phone: '01155556666',
      gender: 'male',
      study_year: 10,
    });
  const kirollos = () =>
    pupil(class10b, {
      name: 'كيرلس ماهر عزيز',
      birth_date: '2010-06-01',
      phone: '01233334444',
      gender: 'male',
      study_year: 10,
    });
  const youssef = () =>
    pupil(class10a, {
      name: 'يوسف نادر حبيب',
      birth_date: '2010-12-12',
      phone: '01011112222',
      gender: 'male',
      study_year: 10,
    });

  const mark = (p: Pupil, item: string, value: number) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/days/${today}/marks`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), item, value })
      .expect(200);
  const completeToday = async (p: Pupil) => {
    for (const [item, v] of Object.entries(CORE)) await mark(p, item, v);
  };
  const board = (p: Pupil, period = 'year') =>
    http(app)
      .get(`/v1/profiles/${p.profileId}/leaderboard?period=${period}`)
      .set('Authorization', p.bearer);
  const addBook = (body: object = {}) =>
    http(app)
      .post('/v1/library/books')
      .set('Authorization', priest)
      .send({ op_id: randomUUID(), title: 'بستان الرهبان', drive_url: DRIVE, ...body })
      .expect(200);
  const reading = (p: Pupil, bookId: string, body: object, opId = randomUUID()) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/library/${bookId}/reading`)
      .set('Authorization', p.bearer)
      .send({ op_id: opId, ...body });

  it('the library: the shelf of his stage, opening, reading, finishing; a book of another stage is not his', async () => {
    const a = await abanoub();
    const mine = await addBook({ title: 'سير الشهداء', stages: ['secondary'], pages: 120 });
    await addBook({ title: 'قصص للإعدادي', stages: ['prep'] });
    const all = await addBook({ title: 'بستان الرهبان', notify: true, notify_text: 'كتاب جميل' });
    await drain();
    const shelf = await http(app)
      .get(`/v1/profiles/${a.profileId}/library`)
      .set('Authorization', a.bearer)
      .expect(200);
    expect(shelf.body.items.map((b: { title: string }) => b.title)).toEqual([
      'بستان الرهبان',
      'سير الشهداء',
    ]);
    expect(shelf.body.items[1]).toMatchObject({
      fresh: true,
      opened: false,
      finished: false,
      page: null,
      drive_url: DRIVE,
    });
    // The priest's words reached him.
    const inbox = await http(app)
      .get(`/v1/profiles/${a.profileId}/inbox`)
      .set('Authorization', a.bearer)
      .expect(200);
    expect(inbox.body.items.filter((i: { kind: string }) => i.kind === 'library')).toEqual([
      expect.objectContaining({
        body: 'أبانوب، كتاب جميل',
        data: { book_id: all.body.id },
      }),
    ]);

    const opened = await reading(a, mine.body.id, {}).expect(200);
    expect(opened.body).toMatchObject({ opened: true, fresh: false, page: null, finished: false });
    await reading(a, mine.body.id, { page: 40 }).expect(200);
    await reading(a, mine.body.id, { page: 121 }).expect(422);
    const opId = randomUUID();
    const done = await reading(a, mine.body.id, { finished: true }, opId).expect(200);
    expect(done.body).toMatchObject({ page: 40, finished: true, finished_at: expect.any(String) });
    expect((await reading(a, mine.body.id, { finished: false }, opId).expect(200)).body).toEqual(
      done.body,
    );
    const prep = (
      await http(app).get('/v1/library/books').set('Authorization', servant).expect(200)
    ).body.items.find((b: { title: string }) => b.title === 'قصص للإعدادي');
    await reading(a, prep.id, {}).expect(404);
    // The priest sees the counts, never who.
    const counts = (
      await http(app).get('/v1/library/books').set('Authorization', servant).expect(200)
    ).body.items.find((b: { id: string }) => b.id === mine.body.id);
    expect(counts).toMatchObject({ opened_count: 1, finished_count: 1 });
  });

  it('reading progress from the offline queue: an older op_id resent after a newer one changes nothing', async () => {
    const a = await abanoub();
    const book = await addBook({ stages: ['secondary'], pages: 200 });
    const first = randomUUID();
    const at10 = await reading(a, book.body.id, { page: 10 }, first).expect(200);
    await reading(a, book.body.id, { page: 40 }).expect(200);
    // The phone never saw the first answer and sends page 10 again with its op_id.
    const replay = await reading(a, book.body.id, { page: 10 }, first).expect(200);
    expect(replay.body).toEqual(at10.body);
    const shelf = await http(app)
      .get(`/v1/profiles/${a.profileId}/library`)
      .set('Authorization', a.bearer)
      .expect(200);
    expect(shelf.body.items[0]).toMatchObject({ id: book.body.id, page: 40 });
  });

  it('the points board of first secondary: both classes together, only those who use the app, no servant', async () => {
    const a = await abanoub();
    const k = await kirollos();
    const y = await youssef();
    // Abanoub: today complete and terce (4 items + 2), and a finished book (10).
    await completeToday(a);
    await mark(a, 'prayer_terce', 1);
    const book = await addBook({ stages: ['secondary'] });
    await reading(a, book.body.id, { finished: true }).expect(200);
    // Kirollos: today complete (5), and a complete day earlier this school year.
    await completeToday(k);
    const earlier = addDays(monthStart, -1);
    const inYear = earlier >= lastNayrouz(today);
    if (inYear) {
      const { programVersionId } = await asSystem(owner, CHURCH_ID, (tx) =>
        tx.enrollment.findFirstOrThrow({ where: { profileId: k.profileId } }),
      );
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.dayLog.create({
          data: {
            tenantId: CHURCH_ID,
            profileId: k.profileId,
            day: dayToDate(earlier),
            programVersionId,
            marks: CORE,
            complete: true,
            itemsDone: 3,
          },
        }),
      );
    }
    // Youssef: today complete (5).
    await completeToday(y);

    const year = await board(a).expect(200);
    expect(year.body).toMatchObject({
      study_year: 10,
      period: 'year',
      from: lastNayrouz(today),
      to: today,
      rules: { mark: 1, complete_day: 2, finished_book: 10 },
      me: { rank: 1, points: 16, of: 3 },
    });
    expect(
      year.body.items.map((r: { rank: number; name: string; points: number; me: boolean }) => [
        r.rank,
        r.name,
        r.points,
        r.me,
      ]),
    ).toEqual([
      [1, 'أبانوب رأفت', 16, true],
      [2, 'كيرلس ماهر', inYear ? 10 : 5, false],
      [inYear ? 3 : 2, 'يوسف نادر', 5, false],
    ]);
    expect(year.body.items[0].parts).toEqual({
      items_done: 4,
      items_points: 4,
      complete_days: 1,
      complete_days_points: 2,
      books: 1,
      books_points: 10,
    });
    // No ids of classmates, and the month board counts this month only.
    expect(JSON.stringify(year.body)).not.toContain(k.profileId);
    const month = await board(k, 'month').expect(200);
    expect(month.body.from).toBe(monthStart);
    expect(
      month.body.items.map((r: { rank: number; name: string; points: number }) => [
        r.rank,
        r.name,
        r.points,
      ]),
    ).toEqual([
      [1, 'أبانوب رأفت', 16],
      [2, 'كيرلس ماهر', 5],
      [2, 'يوسف نادر', 5],
    ]);
    await board(a, 'week').expect(422);
  });

  it('an edit request from the person: a profile written in the app changes at once once approved, and the board follows', async () => {
    const a = await abanoub();
    const y = await youssef();
    await completeToday(y);
    // Youssef wrote the wrong school year: he is in third prep.
    const asked = await http(app)
      .post(`/v1/profiles/${y.profileId}/edit-requests`)
      .set('Authorization', y.bearer)
      .send({
        op_id: randomUUID(),
        changes: { study_year: 9, name: 'يوسف نادر حبيب', mother_phone: '01277776666' },
        note: 'أنا في تالتة إعدادي',
      })
      .expect(200);
    // Only what differs is kept.
    expect(asked.body).toMatchObject({
      state: 'pending',
      changes: { study_year: 9, mother_phone: '+201277776666' },
    });
    expect(asked.body.changes.name).toBeUndefined();
    // One waiting at a time.
    await http(app)
      .post(`/v1/profiles/${y.profileId}/edit-requests`)
      .set('Authorization', y.bearer)
      .send({ op_id: randomUUID(), changes: { gender: 'female' } })
      .expect(409);

    await http(app)
      .post(`/v1/edit-requests/${asked.body.id}/approve`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    await drain();
    const mine = await http(app)
      .get(`/v1/profiles/${y.profileId}/edit-requests`)
      .set('Authorization', y.bearer)
      .expect(200);
    expect(mine.body.items[0]).toMatchObject({ state: 'approved', applied_in: 'core' });
    const about = await http(app)
      .get(`/v1/profiles/${y.profileId}/about`)
      .set('Authorization', y.bearer)
      .expect(200);
    expect(about.body).toMatchObject({ study_year: 9, next_study_year: 10 });
    const inbox = await http(app)
      .get(`/v1/profiles/${y.profileId}/inbox`)
      .set('Authorization', y.bearer)
      .expect(200);
    expect(inbox.body.items.map((i: { kind: string }) => i.kind)).toContain('edit_request');
    // He is on the third-prep board now, with his points; first secondary has Abanoub alone.
    const his = await board(y).expect(200);
    expect(his.body).toMatchObject({ study_year: 9, me: { rank: 1, points: 5, of: 1 } });
    const first = await board(a).expect(200);
    expect(first.body.items.map((r: { name: string }) => r.name)).toEqual(['أبانوب رأفت']);
  });

  it("deleting a profile's data: everything goes, his place on the board included", async () => {
    const a = await abanoub();
    await completeToday(a);
    await http(app)
      .put(`/v1/profiles/${a.profileId}/pin`)
      .set('Authorization', a.bearer)
      .send({ op_id: randomUUID(), pin: '1234' })
      .expect(200);
    await http(app)
      .post(`/v1/profiles/${a.profileId}/sacraments`)
      .set('Authorization', a.bearer)
      .send({ op_id: randomUUID(), kind: 'confession', date: today })
      .expect(200);
    await drain();
    const k = await kirollos();

    // A wrong confirmation changes nothing.
    await http(app)
      .delete(`/v1/profiles/${a.profileId}/data`)
      .set('Authorization', a.bearer)
      .send({ op_id: randomUUID(), confirm: 'كيرلس' })
      .expect(422);
    const res = await http(app)
      .delete(`/v1/profiles/${a.profileId}/data`)
      .set('Authorization', a.bearer)
      .send({ op_id: randomUUID(), confirm: 'أبانوب' });
    expect(res.body.error).toBeUndefined();
    expect(res.status).toBe(200);
    expect(res.body.removed).toMatchObject({ days: 1, marks: 3, sacraments: 1, links: 1 });
    expect(
      (await http(app).get('/v1/profiles').set('Authorization', a.bearer).expect(200)).body.items,
    ).toEqual([]);
    await http(app)
      .get(`/v1/profiles/${a.profileId}/days/${today}`)
      .set('Authorization', a.bearer)
      .expect(403);

    // He is no longer on his classmates' board.
    const kb = await board(k).expect(200);
    expect(kb.body.items.map((r: { name: string }) => r.name)).toEqual(['كيرلس ماهر']);

    // The servant sees him as not using the app: no progress, no contact card.
    const card = await http(app)
      .get(`/v1/people/${a.personRef}/summary`)
      .set('Authorization', servant)
      .expect(200);
    expect(card.body).toMatchObject({ linked: false, streak: null, contact: null });
  });
});
