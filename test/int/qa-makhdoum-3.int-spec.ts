import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DayView, NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { SundayReminders } from '../../src/modules/notebook/application/sunday-reminders';
import { TreeReminder } from '../../src/modules/progress/application/tree-reminder';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoDayStart, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';
const HOUR = 3_600_000;
const CORE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };
/** Where each of the thirty stages starts, in closed complete days (owner, 27 Nov 2026). */
const STAGE_FROM = [
  1, 2, 3, 5, 7, 10, 14, 19, 25, 32, 40, 50, 61, 73, 87, 102, 119, 138, 159, 182, 208, 237, 270,
  307, 349, 397, 452, 516, 600, 730,
];
const stageAfter = (n: number) => STAGE_FROM.filter((from) => n >= from).length;

/**
 * QA, the makhdoum app over weeks and months: the streak and its milestones, the tree through
 * its stages, thirst, death and replanting, medals and their progress, levels and parts moved
 * by the nightly close, the notifications that follow, the day map, confession and communion
 * and the Sunday reminders. Days are lived one after another with the clock set to each day.
 */
describe('QA makhdoum app: weeks and months of use', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(200);
    await put('cohorts/class-4', { name: 'رابعة', kind: 'class', study_year: 4 });
    await put('people/5512', personBody());
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4',
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const inSystem = <T>(fn: () => Promise<T>) => app.get(SystemWork).forTenant(CHURCH_ID, fn);
  const at = (day: string, hour: number) => new Date(cairoDayStart(day).getTime() + hour * HOUR);
  const drain = () => app.get(OutboxWorker).drain(1000);

  /** Mina's mother links him (a strong match: he is alone in Church Admin with her number). */
  async function mina(enrolledOn: string) {
    const mother = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', mother.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
      })
      .expect(200);
    expect(res.body.outcome).toBe('linked');
    const profileId = res.body.profile_id as string;
    await asSystem(owner, CHURCH_ID, (tx) =>
      tx.enrollment.updateMany({
        where: { profileId },
        data: { levelSince: dayToDate(enrolledOn), startedAt: dayToDate(enrolledOn) },
      }),
    );
    await drain();
    return { bearer: mother.bearer, profileId };
  }
  type Person = Awaited<ReturnType<typeof mina>>;

  /** The evening of `day`: the three core items, at 20:00 Cairo. Returns the last answer. */
  async function complete(p: Person, day: string): Promise<DayView & { milestone: number | null }> {
    let view: DayView | undefined;
    let milestone: number | null = null;
    for (const [item, value] of Object.entries(CORE)) {
      view = await inSystem(() =>
        app
          .get(NotebookService)
          .mark(p.profileId, CHURCH_ID, day, { opId: randomUUID(), item, value }, at(day, 20)),
      );
      milestone ??= view.progress.streakMilestone;
    }
    await drain();
    if (!view) throw new Error('no mark was made');
    return { ...view, milestone };
  }
  const midnight = async (day: string) => {
    await app.get(NightlyClose).closeThrough(day);
    await drain();
  };
  const progressAt = (p: Person, when: Date) =>
    inSystem(() => app.get(NotebookService).readProgress(p.profileId, when));
  const medals = async (p: Person) =>
    (
      await http(app)
        .get(`/v1/profiles/${p.profileId}/medals`)
        .set('Authorization', p.bearer)
        .expect(200)
    ).body as {
      earned: { key: string; awarded_on: string }[];
      locked: { key: string; progress: { value: number; goal: number } | null }[];
    };
  const inbox = async (p: Person) =>
    (
      await http(app)
        .get(`/v1/profiles/${p.profileId}/inbox`)
        .set('Authorization', p.bearer)
        .expect(200)
    ).body.items as { kind: string; title: string; body: string; data: Record<string, string> }[];

  it('thirty complete days, six missed, death and a new seed: streak, tree, medals, notifications', async () => {
    // Fixed weeks with no clock change in Egypt, so the hours of thirst are whole days.
    const d0 = '2026-01-05';
    const day = (n: number) => addDays(d0, n);
    const p = await mina(d0);

    // A month of complete days, each closed at midnight.
    const milestones: (number | null)[] = [];
    const stages: number[] = [];
    for (let n = 0; n < 30; n++) {
      const view = await complete(p, day(n));
      milestones.push(view.milestone);
      expect(view.progress.streak).toBe(n + 1);
      // The stage never moves at a mark: it is the stage of the days closed before.
      expect(view.progress.tree.stage).toBe(n === 0 ? 1 : stageAfter(n));
      await midnight(day(n));
      stages.push((await progressAt(p, at(day(n + 1), 1))).tree.stage);
    }
    const expectedMilestones = Array.from({ length: 30 }, (_, i) =>
      [5, 15, 25].includes(i + 1) ? i + 1 : null,
    );
    expect(milestones).toEqual(expectedMilestones);
    expect(stages).toEqual(Array.from({ length: 30 }, (_, i) => stageAfter(i + 1)));
    const month = await progressAt(p, at(day(30), 9));
    expect(month).toMatchObject({
      streak: 30,
      longestStreak: 30,
      level: 1,
      part: 1,
      completeDays: 30,
      daysNeeded: 120,
      tree: {
        stage: 9,
        shape: 'young_tree',
        shapePart: 1,
        shapeParts: 3,
        enduresDays: 5,
        daysOnTree: 30,
        nextStageFrom: 32,
        thirsty: false,
        dead: false,
        plantedOn: d0,
      },
    });

    // Medals: earned on the day that earned them; locked ones say how far he is.
    const m = await medals(p);
    expect(m.earned.map((e) => [e.key, e.awarded_on])).toEqual([
      ['streak_7', day(6)],
      ['streak_30', day(29)],
      ['complete_10', day(9)],
      ['tree_seedling', day(24)],
    ]);
    const locked = new Map(m.locked.map((l) => [l.key, l.progress]));
    expect(locked.get('complete_50')).toEqual({ value: 30, goal: 50 });
    expect(locked.get('streak_100')).toEqual({ value: 30, goal: 100 });
    expect(locked.get('tree_big')).toEqual({ value: 9, goal: 16 });
    expect(locked.get('fruit_1')).toEqual({ value: 9, goal: 21 });
    expect(locked.get('level_2')).toEqual({ value: 1, goal: 2 });
    // One medal notification per day a medal came, after the outbox.
    const medalItems = (await inbox(p)).filter((i) => i.kind === 'medal');
    expect(medalItems.map((i) => i.data.medal_keys).sort()).toEqual(
      ['complete_10', 'streak_30', 'streak_7', 'tree_seedling'].sort(),
    );
    expect(medalItems.every((i) => i.title === 'مينا')).toBe(true);

    // Then he stops. Day 30 is missed and closed: thirst counts from that midnight.
    await midnight(day(30));
    const since = cairoDayStart(day(31));
    const first = await progressAt(p, at(day(31), 12));
    expect(first.streak).toBe(0);
    expect(first.longestStreak).toBe(30);
    expect(first.tree).toMatchObject({
      stage: 9,
      thirsty: true,
      dead: false,
      thirst: {
        level: 2, // floor(12 / 120 x 14) + 1
        state: 'thirsty',
        hours: 12,
        since,
        diesAt: new Date(since.getTime() + 120 * HOUR),
      },
    });
    expect((await progressAt(p, at(day(32), 6))).tree.thirst).toMatchObject({
      level: 4, // 30 hours
      state: 'wilting',
      hours: 30,
    });
    for (let n = 31; n <= 34; n++) await midnight(day(n));
    // The close of the fifth missed day: 96 hours, the 24 hours before it dies.
    const lastDay = await progressAt(p, at(day(35), 1));
    expect(lastDay.tree).toMatchObject({
      thirsty: true,
      dead: false,
      thirst: { level: 12, state: 'last_day', hours: 97 },
    });
    // The tree reminder of that evening reaches him.
    await app.get(TreeReminder).remind(at(day(35), 20));
    await drain();
    expect(
      (await inbox(p)).filter((i) => i.kind === 'tree_reminder').map((i) => i.data.day),
    ).toContain(day(35));

    // The sixth missed day closes: the tree died.
    await midnight(day(35));
    expect((await progressAt(p, at(day(36), 1))).tree).toMatchObject({
      dead: true,
      thirsty: false,
      stage: 9,
      thirst: { level: 15, state: 'dead' },
    });

    // He comes back: a complete day plants a new seed at once.
    const back = await complete(p, day(36));
    expect(back.progress).toMatchObject({
      streak: 1,
      longestStreak: 30,
      completeDays: 31,
      tree: { stage: 1, shape: 'seed', dead: false, plantedOn: day(36), daysOnTree: 0 },
    });
    await midnight(day(36));
    expect((await progressAt(p, at(day(37), 9))).tree).toMatchObject({
      stage: 1,
      daysOnTree: 1,
      thirst: { state: 'watered', level: 1 },
    });
    // A medal is never taken back; progress toward the tree medals follows the new tree.
    const after = await medals(p);
    expect(after.earned.map((e) => e.key)).toContain('tree_seedling');

    // The day map of those five weeks.
    const map = await http(app)
      .get(`/v1/profiles/${p.profileId}/days?from=${day(0)}&to=${day(37)}`)
      .set('Authorization', p.bearer)
      .expect(200);
    expect(map.body.items.map((d: { complete: boolean }) => d.complete)).toEqual([
      ...Array.from({ length: 30 }, () => true),
      ...Array.from({ length: 6 }, () => false),
      true,
      false,
    ]);
  });

  it('a complete day on the last day of the tree saves it, whatever the thirst', async () => {
    const d0 = '2026-02-02';
    const day = (n: number) => addDays(d0, n);
    const p = await mina(d0);
    await complete(p, day(0));
    await midnight(day(0));
    // Seed (lasts 7 days): seven missed days closed, the last day is day 8.
    for (let n = 1; n <= 7; n++) await midnight(day(n));
    expect((await progressAt(p, at(day(8), 21))).tree.thirst).toMatchObject({
      state: 'last_day',
      level: 15 - 1, // floor(165 / 168 x 14) + 1
    });
    const saved = await complete(p, day(8));
    expect(saved.progress.tree).toMatchObject({
      dead: false,
      thirsty: false,
      stage: 1,
      plantedOn: d0,
      thirst: { level: 1, state: 'watered' },
    });
    await midnight(day(8));
    expect((await progressAt(p, at(day(9), 1))).tree).toMatchObject({ stage: 2, daysOnTree: 2 });
  });

  it('the week Egypt leaves summer time: the tree still dies at a midnight, and its last day lasts until then', async () => {
    // Complete on Sunday 24 October 2027, then missed. Thirst starts at the midnight that
    // closes the 25th; Thursday 28 October has 25 hours (summer time ends).
    const p = await mina('2027-10-20');
    await complete(p, '2027-10-24');
    await midnight('2027-10-24');
    for (const d of [
      '2027-10-25',
      '2027-10-26',
      '2027-10-27',
      '2027-10-28',
      '2027-10-29',
      '2027-10-30',
      '2027-10-31',
    ]) {
      await midnight(d);
    }
    // A seed lasts 7 days: it dies at the close of 1 November, its 8th missed day.
    const evening = await progressAt(p, new Date('2027-11-01T21:30:00Z')); // 23:30 Cairo
    expect(evening.tree).toMatchObject({ dead: false, thirst: { state: 'last_day' } });
    expect(evening.tree.thirst.diesAt).toEqual(cairoDayStart('2027-11-02'));
    // A complete day at 23:30 still saves it, as the reading said.
    const saved = await inSystem(async (): Promise<DayView | undefined> => {
      let view: DayView | undefined;
      for (const [item, value] of Object.entries(CORE)) {
        view = await app
          .get(NotebookService)
          .mark(
            p.profileId,
            CHURCH_ID,
            '2027-11-01',
            { opId: randomUUID(), item, value },
            new Date('2027-11-01T21:30:00Z'),
          );
      }
      return view;
    });
    expect(saved?.progress.tree).toMatchObject({ dead: false, thirst: { state: 'watered' } });
  });

  it('months: the nightly close moves the part at 120 complete days and the level after three parts', async () => {
    const s = addDays(today, -400);
    const day = (n: number) => addDays(s, n);
    const p = await mina(s);
    const insertComplete = async (from: number, to: number) => {
      const { programVersionId } = await asSystem(owner, CHURCH_ID, (tx) =>
        tx.enrollment.findFirstOrThrow({ where: { profileId: p.profileId } }),
      );
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.dayLog.createMany({
          data: Array.from({ length: to - from + 1 }, (_, i) => ({
            tenantId: CHURCH_ID,
            profileId: p.profileId,
            day: dayToDate(day(from + i)),
            programVersionId,
            marks: CORE,
            complete: true,
            itemsDone: 3,
          })),
        }),
      );
      await inSystem(() => app.get(NotebookService).rebuildProgress(CHURCH_ID, p.profileId));
    };

    // Four months of complete days, closed night by night (the history is written at once).
    await insertComplete(0, 118);
    await midnight(day(118));
    expect(await progressAt(p, at(day(119), 9))).toMatchObject({
      level: 1,
      part: 1,
      completeDays: 119,
    });
    // The 120th complete day fills the part; it moves at midnight, not at the mark.
    const full = await complete(p, day(119));
    expect(full.progress).toMatchObject({ level: 1, part: 1, completeDays: 120 });
    await midnight(day(119));
    expect(await progressAt(p, at(day(120), 9))).toMatchObject({
      level: 1,
      part: 2,
      completeDays: 0,
      daysNeeded: 120,
    });
    const levelUps = (await inbox(p)).filter((i) => i.kind === 'level_up');
    expect(levelUps).toEqual([
      expect.objectContaining({ data: { level: '1', part: '2' }, title: 'مينا' }),
    ]);

    // Eight more months: parts 2 and 3. The level moves after the third part.
    await insertComplete(120, 358);
    await midnight(day(358));
    expect(await progressAt(p, at(day(359), 9))).toMatchObject({
      level: 1,
      part: 3,
      completeDays: 119,
    });
    await complete(p, day(359));
    await midnight(day(359));
    expect(await progressAt(p, at(day(360), 9))).toMatchObject({
      level: 2,
      part: 1,
      completeDays: 0,
    });
    const after = await inbox(p);
    expect(
      after
        .filter((i) => i.kind === 'level_up')
        .map((i) => `${i.data.level}-${i.data.part}`)
        .sort(),
    ).toEqual(['1-2', '1-3', '2-1']);
    const m = await medals(p);
    expect(m.earned.find((e) => e.key === 'level_2')?.awarded_on).toBe(day(359));
  });

  it('the 120th complete day moves the part at the close, marked late or on time alike', async () => {
    // Two brothers with the same 119 complete days. Day 119 is the 120th complete day: Mina
    // marks it that evening, Bishoy the next morning (no network the night before).
    const s = '2025-01-06';
    const day = (n: number) => addDays(s, n);
    const p = await mina(s);
    await integrationPut(
      app,
      'people/5513',
      personBody({
        name: 'بيشوي عادل فهيم',
        birth_date: '2013-01-20',
        family_ref: 'fam-2',
        phones: { mother: ['01122334455'] },
      }),
    ).expect(200);
    const father = await signedInAccount(app, owner);
    const joined = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', father.bearer)
      .send({
        op_id: randomUUID(),
        name: 'بيشوي عادل فهيم',
        birth_date: '2013-01-20',
        phone: '01122334455',
      })
      .expect(200);
    const b = { bearer: father.bearer, profileId: joined.body.profile_id as string };
    for (const who of [p, b]) {
      await asSystem(owner, CHURCH_ID, async (tx) => {
        await tx.enrollment.updateMany({
          where: { profileId: who.profileId },
          data: { levelSince: dayToDate(s), startedAt: dayToDate(s) },
        });
        const { programVersionId } = await tx.enrollment.findFirstOrThrow({
          where: { profileId: who.profileId },
        });
        await tx.dayLog.createMany({
          data: Array.from({ length: 119 }, (_, i) => ({
            tenantId: CHURCH_ID,
            profileId: who.profileId,
            day: dayToDate(day(i)),
            programVersionId,
            marks: CORE,
            complete: true,
            itemsDone: 3,
          })),
        });
      });
      await inSystem(() => app.get(NotebookService).rebuildProgress(CHURCH_ID, who.profileId));
    }
    await midnight(day(118));

    await complete(p, day(119)); // on time
    await midnight(day(119));
    // Bishoy, the next morning at 08:00: yesterday late, then today in the evening.
    for (const [item, value] of Object.entries(CORE)) {
      await inSystem(() =>
        app
          .get(NotebookService)
          .mark(
            b.profileId,
            CHURCH_ID,
            day(119),
            { opId: randomUUID(), item, value },
            at(day(120), 8),
          ),
      );
    }
    await complete(p, day(120));
    await complete(b, day(120));
    // Before the close, the late part shows full, never more than it needs.
    expect(await progressAt(b, at(day(120), 21))).toMatchObject({ part: 1, completeDays: 120 });
    await midnight(day(120));

    const onTime = await progressAt(p, at(day(121), 9));
    expect(onTime).toMatchObject({ level: 1, part: 2, completeDays: 1 });
    // Bishoy's 120th day came late: the part moves as if it had come on time (owner, 30
    // November 2026, S-088), so his next complete day is the new part's first.
    const late = await progressAt(b, at(day(121), 9));
    expect(late).toMatchObject({ level: 1, part: 2, completeDays: 1 });
  });

  it('confession and communion: dates only, they never touch the day, the streak or the tree', async () => {
    const p = await mina(addDays(today, -10));
    await http(app)
      .post(`/v1/profiles/${p.profileId}/days/${today}/marks`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);
    const before = await http(app)
      .get(`/v1/profiles/${p.profileId}/days/${today}`)
      .set('Authorization', p.bearer)
      .expect(200);
    const record = (kind: string, date: string, opId = randomUUID()) =>
      http(app)
        .post(`/v1/profiles/${p.profileId}/sacraments`)
        .set('Authorization', p.bearer)
        .send({ op_id: opId, kind, date });

    const opId = randomUUID();
    const communion = await record('communion', addDays(today, -3), opId).expect(200);
    expect(communion.body).toMatchObject({
      kind: 'communion',
      date: addDays(today, -3),
      last_communion: addDays(today, -3),
      last_confession: null,
    });
    expect((await record('communion', addDays(today, -3), opId).expect(200)).body).toEqual(
      communion.body,
    );
    await record('communion', addDays(today, -90)).expect(200);
    const tooOld = await record('communion', addDays(today, -91)).expect(422);
    expect(tooOld.body.error.details.fields[0].field).toBe('date');
    await record('communion', addDays(today, 1)).expect(422);
    await record('confession', addDays(today, -1)).expect(422);
    const confession = await record('confession', today).expect(200);
    expect(confession.body).toMatchObject({
      last_confession: today,
      last_communion: addDays(today, -3),
    });
    const afterDay = await http(app)
      .get(`/v1/profiles/${p.profileId}/days/${today}`)
      .set('Authorization', p.bearer)
      .expect(200);
    expect(afterDay.body).toEqual(before.body);
  });

  it('a sacrament sent again with its op_id answers the first result and records nothing new', async () => {
    const p = await mina(addDays(today, -10));
    const opId = randomUUID();
    const send = (date: string) =>
      http(app)
        .post(`/v1/profiles/${p.profileId}/sacraments`)
        .set('Authorization', p.bearer)
        .send({ op_id: opId, kind: 'communion', date });
    const first = await send(addDays(today, -10)).expect(200);
    // The app's queue resends a write with its original op_id and its original body; a
    // corrected date is a new write with a new op_id (docs/api/README.md, Offline;
    // docs/api-conventions.md: repeating a request). The repeat answers the first result.
    const again = await send(addDays(today, -10)).expect(200);
    expect(again.body).toEqual(first.body);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.sacramentEvent.count({ where: { profileId: p.profileId } }),
      ),
    ).resolves.toBe(1);
  });

  it('the Sunday reminders: communion after a week without one, confession on the first Sunday after a month', async () => {
    const p = await mina(addDays(today, -10));
    const record = (kind: string, date: string) =>
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.sacramentEvent.create({
          data: {
            tenantId: CHURCH_ID,
            profileId: p.profileId,
            kind,
            date: dayToDate(date),
            source: 'self',
          },
        }),
      );
    await record('communion', '2026-11-29'); // exactly a week before Sunday 6 December
    await record('confession', '2026-11-05'); // a month before
    const reminders = async () =>
      (await inbox(p))
        .filter((i) => i.kind.endsWith('_reminder'))
        .map((i) => `${i.kind}:${i.data.day}`)
        .sort();

    // Sunday 6 December 2026, 11:00 Cairo: not the profile's hour yet.
    await app.get(SundayReminders).remind(new Date('2026-12-06T09:10:00Z'));
    await drain();
    expect(await reminders()).toEqual([]);
    // 12:00 Cairo: the first Sunday of the month.
    await app.get(SundayReminders).remind(new Date('2026-12-06T10:10:00Z'));
    await drain();
    expect(await reminders()).toEqual([
      'communion_reminder:2026-12-06',
      'confession_reminder:2026-12-06',
    ]);
    // He receives communion on Thursday; the next Sunday is not the first of the month.
    await record('communion', '2026-12-10');
    await app.get(SundayReminders).remind(new Date('2026-12-13T10:10:00Z'));
    await drain();
    expect(await reminders()).toEqual([
      'communion_reminder:2026-12-06',
      'confession_reminder:2026-12-06',
    ]);
    // He turns the communion reminder off: nothing more of that kind.
    await http(app)
      .put(`/v1/profiles/${p.profileId}/notification-prefs`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), items: [{ kind: 'communion_reminder', enabled: false }] })
      .expect(200);
    await app.get(SundayReminders).remind(new Date('2026-12-27T10:10:00Z'));
    await drain();
    expect(await reminders()).toEqual([
      'communion_reminder:2026-12-06',
      'confession_reminder:2026-12-06',
    ]);
  });
});
