import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { periodRange } from '../../src/modules/supervision/domain/leaderboard';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view';

/**
 * S-086 «النقط والترتيب» (owner, 30 November 2026): one board per school year of the church,
 * for the people who use the app. Points: 1 an item reached, 2 a complete day, 10 a finished
 * book. A servant sees the boards of the years of the people he follows.
 */
describe('S-086 points and the board of each school year', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let classes: Record<string, string>;
  let servant: string;
  let priest: string;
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
    for (const [ref, year] of [
      ['class-11b', 11],
      ['class-11g', 11],
      ['class-10', 10],
    ] as const) {
      await put(`cohorts/${ref}`, { name: ref, kind: 'class', study_year: year, updated_at: AT });
    }
    await put('people/5512', personBody({ study_year: 11 }));
    // In Church Admin, never joined the app: not on the board.
    await put(
      'people/5530',
      personBody({ name: 'بولا عماد فوزي', study_year: 11, family_ref: null }),
    );
    for (const [ref, name] of [
      ['900', 'بيشوي سمير حنا'],
      ['950', 'أبونا يوحنا فايز'],
    ]) {
      await put(
        `people/${ref}`,
        personBody({ name, study_year: 11, family_ref: null, phones: {} }),
      );
    }
    const assign = (ref: string, body: object) =>
      put(`assignments/${ref}`, { updated_at: AT, ...body });
    await assign('m-5512', { kind: 'membership', person_ref: '5512', cohort_ref: 'class-11b' });
    await assign('m-5530', { kind: 'membership', person_ref: '5530', cohort_ref: 'class-11b' });
    await assign('a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-11b',
      permissions: ['view'],
    });
    await assign('a-950', { kind: 'priest', person_ref: '950' });
    classes = {};
    for (const ref of ['class-11b', 'class-11g', 'class-10']) {
      classes[ref] = (
        await asSystem(owner, CHURCH_ID, (tx) =>
          tx.cohort.findFirstOrThrow({ where: { externalRef: ref } }),
        )
      ).id;
    }
    servant = await servantSession(app, 'uid-900', '900');
    priest = await servantSession(app, 'uid-950', '950');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  async function join(cohort: string, entry: object, by = priest) {
    const invite = await http(app)
      .post(`/v1/cohorts/${classes[cohort]}/invite`)
      .set('Authorization', by)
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

  /** Mina (class 11 boys, Church Admin's 5512), Katrine (class 11 girls), Youssef (year 10). */
  async function people() {
    const mina = await join('class-11b', {
      name: 'مينا عادل فهيم',
      birth_date: '2015-03-14',
      phone: '01012345678',
      gender: 'male',
      study_year: 11,
    });
    const katrine = await join('class-11g', {
      name: 'كاترين فادي لطيف',
      birth_date: '2010-03-03',
      phone: '01223456789',
      gender: 'female',
      study_year: 11,
    });
    const youssef = await join('class-10', {
      name: 'يوسف ماجد رزق',
      birth_date: '2011-05-05',
      phone: '01112345670',
      gender: 'male',
      study_year: 10,
    });
    return { mina, katrine, youssef };
  }

  const mark = (p: { bearer: string; profileId: string }, item: string, value: number) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/days/${today}/marks`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), item, value })
      .expect(200);
  const board = (p: { bearer: string; profileId: string }, q = '') =>
    http(app).get(`/v1/profiles/${p.profileId}/leaderboard${q}`).set('Authorization', p.bearer);

  it("a makhdoum sees his school year's board: names, points, places, where they come from", async () => {
    const { mina, katrine, youssef } = await people();
    // Mina completes today: three items reached (3) and a complete day (2).
    await mark(mina, 'prayer_prime', 1);
    await mark(mina, 'prayer_compline', 1);
    await mark(mina, 'bible', 2);
    // Katrine reaches one item (1) and finishes a book (10).
    await mark(katrine, 'prayer_prime', 1);
    const book = await http(app)
      .post('/v1/library/books')
      .set('Authorization', priest)
      .send({ op_id: randomUUID(), title: 'بستان الرهبان', drive_url: DRIVE })
      .expect(200);
    await http(app)
      .post(`/v1/profiles/${katrine.profileId}/library/${book.body.id}/reading`)
      .set('Authorization', katrine.bearer)
      .send({ op_id: randomUUID(), finished: true })
      .expect(200);
    await mark(youssef, 'prayer_prime', 1);

    const res = await board(mina).expect(200);
    expect(res.body).toEqual({
      study_year: 11,
      period: 'year',
      from: periodRange('year', today).from,
      to: today,
      rules: { mark: 1, complete_day: 2, finished_book: 10 },
      items: [
        {
          rank: 1,
          name: 'كاترين فادي',
          points: 11,
          me: false,
          parts: {
            items_done: 1,
            items_points: 1,
            complete_days: 0,
            complete_days_points: 0,
            books: 1,
            books_points: 10,
          },
        },
        {
          rank: 2,
          name: 'مينا عادل',
          points: 5,
          me: true,
          parts: {
            items_done: 3,
            items_points: 3,
            complete_days: 1,
            complete_days_points: 2,
            books: 0,
            books_points: 0,
          },
        },
      ],
      me: { rank: 2, points: 5, of: 2 },
    });
    // No ids of anyone else, and nobody of another year, the servant or the priest.
    expect(JSON.stringify(res.body)).not.toContain(katrine.profileId);
    const other = await board(youssef).expect(200);
    expect(other.body.items.map((i: { name: string }) => i.name)).toEqual(['يوسف ماجد']);
  });

  it('the month counts from the 1st, the year from the Nayrouz; equal points share a place', async () => {
    const { mina, katrine } = await people();
    const { from: monthStart } = periodRange('month', today);
    const { from: yearStart } = periodRange('year', today);
    const lastMonth = addDays(monthStart, -1);
    const { programVersionId } = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId: mina.profileId } }),
    );
    const day = (profileId: string, d: string, itemsDone: number, complete: boolean) =>
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.dayLog.create({
          data: {
            tenantId: CHURCH_ID,
            profileId,
            day: dayToDate(d),
            programVersionId,
            marks: {},
            itemsDone,
            complete,
          },
        }),
      );
    await day(mina.profileId, today, 3, true);
    await day(katrine.profileId, today, 3, true);
    if (lastMonth >= yearStart) await day(mina.profileId, lastMonth, 2, false);

    const month = await board(mina, '?period=month').expect(200);
    expect(month.body).toMatchObject({ period: 'month', from: monthStart });
    expect(
      month.body.items.map((i: { rank: number; points: number }) => [i.rank, i.points]),
    ).toEqual([
      [1, 5],
      [1, 5],
    ]);
    const year = await board(mina).expect(200);
    expect(year.body.me.points).toBe(lastMonth >= yearStart ? 7 : 5);
    await board(mina, '?period=week').expect(422);
  });

  it("a servant sees his people's years; his own people carry their person_ref and are logged", async () => {
    const { mina, katrine } = await people();
    const res = await http(app).get('/v1/leaderboard').set('Authorization', servant).expect(200);
    expect(res.body).toMatchObject({ study_years: [11], study_year: 11 });
    const refs = Object.fromEntries(
      (res.body.items as { name: string; person_ref: string | null }[]).map((i) => [
        i.name,
        i.person_ref,
      ]),
    );
    expect(refs).toEqual({ 'مينا عادل': '5512', 'كاترين فادي': null });
    await expect(
      asSystem(owner, CHURCH_ID, (tx) => tx.accessLog.findMany({ where: { what: 'leaderboard' } })),
    ).resolves.toEqual([expect.objectContaining({ profileId: mina.profileId })]);
    expect(katrine.profileId).not.toBe(mina.profileId);
    await http(app).get('/v1/leaderboard?study_year=10').set('Authorization', servant).expect(403);
    await http(app).get('/v1/leaderboard?study_year=19').set('Authorization', servant).expect(422);

    const all = await http(app)
      .get('/v1/leaderboard?study_year=10')
      .set('Authorization', priest)
      .expect(200);
    expect(all.body.study_years).toEqual([10, 11]);
    expect(all.body.items).toEqual([
      expect.objectContaining({ name: 'يوسف ماجد', person_ref: expect.stringMatching(/^core:/) }),
    ]);
    // A makhdoum's session cannot open the servant's board.
    await http(app).get('/v1/leaderboard').set('Authorization', mina.bearer).expect(403);
  });

  it('progress:rebuild recounts the items reached of days written before points existed', async () => {
    const { mina } = await people();
    await mark(mina, 'prayer_prime', 1);
    await asSystem(owner, CHURCH_ID, (tx) =>
      tx.dayLog.updateMany({ where: { profileId: mina.profileId }, data: { itemsDone: 0 } }),
    );
    const { NotebookService } = await import('../../src/modules/notebook');
    const { SystemWork } = await import('../../src/platform/database/system-work');
    const changed = await app
      .get(SystemWork)
      .forTenant(CHURCH_ID, () => app.get(NotebookService).rebuildPoints(mina.profileId));
    expect(changed).toBe(1);
    expect((await board(mina).expect(200)).body.me.points).toBe(1);
  });
});
