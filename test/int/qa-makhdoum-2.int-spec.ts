import { keptFastOn, metanoiasApply } from '../../src/platform/time/coptic';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { weekdayOf } from '../../src/modules/notebook/domain/rule';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoDayStart, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const HOUR = 3_600_000;
const CORE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };
const PROGRAM_KEYS = [
  'prayer_prime',
  'prayer_terce',
  'prayer_sext',
  'prayer_none',
  'prayer_vespers',
  'prayer_compline',
  'prayer_midnight',
  'bible',
  'jesus_prayer',
  'metanoia',
  'fasting',
];
/** The program's items the church's calendar keeps on a day (S-089): see churchDayItems. */
const keysOn = (day: string) =>
  PROGRAM_KEYS.filter((k) =>
    k === 'metanoia' ? metanoiasApply(day) : k === 'fasting' ? keptFastOn(day) !== null : true,
  );

/**
 * QA, the makhdoum app: the notebook day by day. Reading a day, marking every kind of item,
 * the offline queue (op_id replay), caps, late marks in the grace window, past and future
 * days, the rule by weekday, the complete day, a servant's personal rule from a date.
 */
describe('QA makhdoum app: the notebook day by day', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class8: string;
  let servant: string;
  const today = cairoToday();
  const yesterday = addDays(today, -1);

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
    await put('people/900', personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }));
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      permissions: ['view', 'set_rule'],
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

  /** Mariam writes her own profile from her class link (a new Core profile). */
  async function mariam() {
    const invite = await http(app)
      .post(`/v1/cohorts/${class8}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const me = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', me.bearer)
      .send({
        op_id: randomUUID(),
        invite: invite.body.token,
        name: 'مريم جرجس سليمان',
        birth_date: '2012-04-04',
        phone: '01066667777',
        gender: 'female',
        study_year: 8,
      })
      .expect(200);
    await app.get(OutboxWorker).drain(200);
    const profileId = res.body.profile_id as string;
    const { personRef } = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: profileId } }),
    );
    return { bearer: me.bearer, profileId, personRef: personRef! };
  }

  type Person = Awaited<ReturnType<typeof mariam>>;

  const mark = (p: Person, day: string, item: string, value: number, opId = randomUUID()) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/days/${day}/marks`)
      .set('Authorization', p.bearer)
      .send({ op_id: opId, item, value });
  const readDay = (p: Person, day: string) =>
    http(app).get(`/v1/profiles/${p.profileId}/days/${day}`).set('Authorization', p.bearer);
  const value = (body: { items: { key: string; value: number }[] }, key: string) =>
    body.items.find((i) => i.key === key)?.value;
  const inSystem = <T>(fn: () => Promise<T>) => app.get(SystemWork).forTenant(CHURCH_ID, fn);

  /** Days written before today, as the app would have left them, then progress rebuilt. */
  async function history(p: Person, days: { ago: number; marks: object; complete: boolean }[]) {
    const oldest = dayToDate(addDays(today, -Math.max(...days.map((d) => d.ago))));
    await asSystem(owner, CHURCH_ID, async (tx) => {
      await tx.enrollment.updateMany({
        where: { profileId: p.profileId },
        data: { levelSince: oldest, startedAt: oldest },
      });
      const { programVersionId } = await tx.enrollment.findFirstOrThrow({
        where: { profileId: p.profileId },
      });
      await tx.dayLog.createMany({
        data: days.map((d) => ({
          tenantId: CHURCH_ID,
          profileId: p.profileId,
          day: dayToDate(addDays(today, -d.ago)),
          programVersionId,
          marks: d.marks,
          complete: d.complete,
          itemsDone: Object.keys(d.marks).length,
        })),
      });
    });
    await inSystem(() => app.get(NotebookService).rebuildProgress(CHURCH_ID, p.profileId));
  }

  it('an ordinary day: every item type, caps, the complete day and unmarking', async () => {
    const p = await mariam();
    const fresh = await readDay(p, today).expect(200);
    expect(fresh.body).toMatchObject({ day: today, editable: true, complete: false });
    expect(fresh.body.items.map((i: { key: string }) => i.key)).toEqual(keysOn(today));
    expect(fresh.body.items.every((i: { value: number }) => i.value === 0)).toBe(true);
    expect(
      fresh.body.items.filter((i: { core: boolean }) => i.core).map((i: { key: string }) => i.key),
    ).toEqual(['prayer_prime', 'prayer_compline', 'bible']);
    expect(fresh.body.progress).toMatchObject({
      streak: 0,
      longest_streak: 0,
      level: 1,
      part: 1,
      complete_days: 0,
      days_needed: 120,
      streak_milestone: null,
      tree: { stage: 0, shape: null, dead: false, thirst: { level: 0, state: 'none' } },
    });

    // Morning: باكر, then a chapter of the Bible. A mark counts for the streak at once.
    const prime = await mark(p, today, 'prayer_prime', 1).expect(200);
    expect(prime.body.progress.streak).toBe(1);
    expect(prime.body.complete).toBe(false);
    const oneChapter = await mark(p, today, 'bible', 1).expect(200);
    expect(value(oneChapter.body, 'bible')).toBe(1);
    // Counts above the target are kept at the target.
    const prayer = await mark(p, today, 'jesus_prayer', 120).expect(200);
    expect(value(prayer.body, 'jesus_prayer')).toBe(50);
    // Metanoias and the fast only on the days the church's calendar asks them (S-089).
    await mark(p, today, 'metanoia', 5).expect(metanoiasApply(today) ? 200 : 422);
    await mark(p, today, 'fasting', 1).expect(keptFastOn(today) ? 200 : 422);
    // Not a whole number, negative, not an item, a check above 1.
    await mark(p, today, 'jesus_prayer', 1.5).expect(422);
    await mark(p, today, 'jesus_prayer', -1).expect(422);
    const psalm = await mark(p, today, 'psalm_50', 1).expect(422);
    expect(psalm.body.error.details.fields[0].field).toBe('item');
    const check = await mark(p, today, 'prayer_terce', 3).expect(200);
    expect(value(check.body, 'prayer_terce')).toBe(1);

    // Still not complete: compline and the second chapter are missing.
    expect(check.body.complete).toBe(false);
    await mark(p, today, 'bible', 2).expect(200);
    const done = await mark(p, today, 'prayer_compline', 1).expect(200);
    expect(done.body.complete).toBe(true);
    expect(done.body.progress).toMatchObject({
      streak: 1,
      complete_days: 1,
      tree: { stage: 1, shape: 'seed', planted_on: today, days_on_tree: 0 },
    });

    // She unticks compline by mistake: no longer complete, the seed is not planted.
    const undone = await mark(p, today, 'prayer_compline', 0).expect(200);
    expect(undone.body).toMatchObject({ complete: false });
    expect(undone.body.progress).toMatchObject({
      streak: 1,
      complete_days: 0,
      tree: { stage: 0, planted_on: null },
    });
    const again = await mark(p, today, 'prayer_compline', 1).expect(200);
    expect(again.body.complete).toBe(true);

    // The week strip: today complete, yesterday untouched.
    const strip = await http(app)
      .get(`/v1/profiles/${p.profileId}/days?from=${yesterday}&to=${today}`)
      .set('Authorization', p.bearer)
      .expect(200);
    expect(strip.body.items).toEqual([
      { day: yesterday, complete: false, marked: false },
      { day: today, complete: true, marked: true },
    ]);
    // GET .../progress is the home screen: the same block as the day.
    const home = await http(app)
      .get(`/v1/profiles/${p.profileId}/progress`)
      .set('Authorization', p.bearer)
      .expect(200);
    const day = await readDay(p, today).expect(200);
    expect(home.body).toEqual(day.body.progress);
  });

  it('the offline queue: each mark sent again with its op_id changes nothing and answers the first result', async () => {
    const p = await mariam();
    const first = randomUUID();
    const a = await mark(p, today, 'bible', 1, first).expect(200);
    await mark(p, today, 'bible', 2).expect(200);
    // The phone resends the first mark (it never saw the answer).
    const replay = await mark(p, today, 'bible', 1, first).expect(200);
    expect(replay.body).toEqual(a.body);
    expect(value((await readDay(p, today).expect(200)).body, 'bible')).toBe(2);
    // The same op_id with another body still answers the first result.
    const odd = await mark(p, today, 'jesus_prayer', 9, first).expect(200);
    expect(odd.body).toEqual(a.body);
    expect(value((await readDay(p, today).expect(200)).body, 'jesus_prayer')).toBe(0);
  });

  it('the offline queue while the tree is thirsty: the replay of a mark answers 200 with the first result', async () => {
    const p = await mariam();
    // Complete three days ago; the two days since were missed and closed.
    await history(p, [{ ago: 3, marks: CORE, complete: true }]);
    await app.get(NightlyClose).closeThrough(yesterday);
    const opId = randomUUID();
    const first = await mark(p, today, 'prayer_prime', 1, opId).expect(200);
    expect(first.body.progress.tree.thirsty).toBe(true);
    expect(first.body.progress.tree.thirst.since).toEqual(expect.any(String));

    // No answer reached the phone; it sends the queued mark again with its op_id.
    const replay = await mark(p, today, 'prayer_prime', 1, opId);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
  });

  it('late marks: yesterday stays open for 24 hours after it ends, older and future days are refused', async () => {
    const p = await mariam();
    await history(p, [
      { ago: 3, marks: CORE, complete: true },
      { ago: 2, marks: CORE, complete: true },
    ]);
    await app.get(NightlyClose).closeThrough(yesterday); // yesterday missed: thirst started
    const thirsty = await readDay(p, today).expect(200);
    expect(thirsty.body.progress).toMatchObject({
      streak: 0,
      tree: { thirsty: true, thirst: { since: cairoDayStart(today).toISOString() } },
    });

    // In the morning she marks yesterday's prayers (she prayed but had no network).
    const y = await readDay(p, yesterday).expect(200);
    expect(y.body.editable).toBe(true);
    for (const [item, v] of Object.entries(CORE)) await mark(p, yesterday, item, v).expect(200);
    const after = await readDay(p, today).expect(200);
    expect(after.body.progress).toMatchObject({
      streak: 3,
      longest_streak: 3,
      complete_days: 3,
      tree: { thirsty: false, days_on_tree: 3, thirst: { state: 'watered' } },
    });

    const old = await mark(p, addDays(today, -2), 'bible', 1).expect(409);
    expect(old.body.error.code).toBe('conflict');
    expect((await readDay(p, addDays(today, -2)).expect(200)).body.editable).toBe(false);
    const future = await mark(p, addDays(today, 1), 'bible', 1).expect(422);
    expect(future.body.error.details.fields[0].field).toBe('day');
    await readDay(p, addDays(today, 1)).expect(422);
  });

  it('the grace window by the clock: yesterday is open until midnight tonight, closed one second after', async () => {
    const p = await mariam();
    const notebook = app.get(NotebookService);
    const day = '2026-11-10';
    const lastMinute = new Date(cairoDayStart('2026-11-12').getTime() - 60_000); // 11 Nov 23:59
    const justAfter = new Date(cairoDayStart('2026-11-12').getTime() + 1000); // 12 Nov 00:00:01
    await asSystem(owner, CHURCH_ID, (tx) =>
      tx.enrollment.updateMany({
        where: { profileId: p.profileId },
        data: { levelSince: dayToDate('2026-11-01'), startedAt: dayToDate('2026-11-01') },
      }),
    );
    const late = await inSystem(() =>
      notebook.mark(
        p.profileId,
        CHURCH_ID,
        day,
        { opId: randomUUID(), item: 'bible', value: 1 },
        lastMinute,
      ),
    );
    expect(late.editable).toBe(true);
    await expect(
      inSystem(() =>
        notebook.mark(
          p.profileId,
          CHURCH_ID,
          day,
          { opId: randomUUID(), item: 'bible', value: 2 },
          justAfter,
        ),
      ),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it("a servant's personal rule from a date: the weekdays follow it from then on, past days keep theirs", async () => {
    const p = await mariam();
    await mark(p, today, 'prayer_prime', 1).expect(200);
    const tomorrow = addDays(today, 1);
    const dayAfter = addDays(today, 2);
    const wTomorrow = weekdayOf(tomorrow);
    const wDayAfter = weekdayOf(dayAfter);
    // Tomorrow's weekday: only the Bible, three chapters. The day after: terce and the Jesus
    // Prayer, no core item at all. Every other weekday: the three core items.
    const weekdays = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      items:
        weekday === wTomorrow
          ? [{ key: 'bible', target: 3 }]
          : weekday === wDayAfter
            ? [
                { key: 'prayer_terce', target: 1 },
                { key: 'jesus_prayer', target: 20 },
              ]
            : Object.entries(CORE).map(([key, target]) => ({ key, target })),
    }));
    const set = await http(app)
      .put(`/v1/people/${p.personRef}/rule`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID(), effective_date: tomorrow, weekdays })
      .expect(200);
    // (What PUT answers for a rule starting later is checked in its own test below.)
    expect(set.body.weekdays).toHaveLength(7);

    // Today is unchanged: the program's items, as the church's calendar keeps them today.
    const now = await readDay(p, today).expect(200);
    expect(now.body.items).toHaveLength(keysOn(today).length);
    // She cannot set her own rule.
    await http(app)
      .put(`/v1/people/${p.personRef}/rule`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), effective_date: tomorrow, weekdays })
      .expect(403);

    // She is told her rule changed.
    await app.get(OutboxWorker).drain(200);
    const inbox = await http(app)
      .get(`/v1/profiles/${p.profileId}/inbox`)
      .set('Authorization', p.bearer)
      .expect(200);
    expect(inbox.body.items.map((i: { kind: string }) => i.kind)).toContain('rule_changed');

    // Tomorrow noon and the day after, as the app will see them.
    const notebook = app.get(NotebookService);
    const noon = (d: string) => new Date(cairoDayStart(d).getTime() + 12 * HOUR);
    const t = await inSystem(() => notebook.readDay(p.profileId, tomorrow, noon(tomorrow)));
    expect(t.items.map((i) => [i.key, i.target, i.core])).toEqual([['bible', 3, true]]);
    const capped = await inSystem(() =>
      notebook.mark(
        p.profileId,
        CHURCH_ID,
        tomorrow,
        { opId: randomUUID(), item: 'bible', value: 2 },
        noon(tomorrow),
      ),
    );
    expect(capped.complete).toBe(false); // the personal target is 3, not the program's 2
    const full = await inSystem(() =>
      notebook.mark(
        p.profileId,
        CHURCH_ID,
        tomorrow,
        { opId: randomUUID(), item: 'bible', value: 9 },
        noon(tomorrow),
      ),
    );
    expect(full.items[0]!.value).toBe(3);
    expect(full.complete).toBe(true);
    await expect(
      inSystem(() =>
        notebook.mark(
          p.profileId,
          CHURCH_ID,
          tomorrow,
          { opId: randomUUID(), item: 'prayer_prime', value: 1 },
          noon(tomorrow),
        ),
      ),
    ).rejects.toMatchObject({ code: 'validation_failed' });

    // A weekday with no core item is complete when every item reaches its target.
    const mark2 = (item: string, v: number) =>
      inSystem(() =>
        notebook.mark(
          p.profileId,
          CHURCH_ID,
          dayAfter,
          { opId: randomUUID(), item, value: v },
          noon(dayAfter),
        ),
      );
    expect((await mark2('prayer_terce', 1)).complete).toBe(false);
    expect((await mark2('jesus_prayer', 20)).complete).toBe(true);

    // Today, written before the rule existed, still shows the program's rule.
    const back = await inSystem(() => notebook.readDay(p.profileId, today, noon(dayAfter)));
    expect(back.items).toHaveLength(keysOn(today).length);
  });

  it('a rule set from tomorrow: the servant can save it', async () => {
    const p = await mariam();
    const tomorrow = addDays(today, 1);
    const bibleOnly = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      items: [{ key: 'bible', target: 3 }],
    }));
    await http(app)
      .put(`/v1/people/${p.personRef}/rule`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID(), effective_date: tomorrow, weekdays: bibleOnly })
      .expect(200);
    // Showing the saved rule that starts later is a missing feature (A3): the PUT and the
    // reads return the rule in force today (S-017, S-062), and no route shows an upcoming one.
  });

  it('the complete day is the three core items only: all eight others without them is not complete', async () => {
    const p = await mariam();
    let body: { complete: boolean } | undefined;
    for (const key of keysOn(today).filter((k) => !(k in CORE))) {
      const target = key === 'jesus_prayer' ? 50 : key === 'metanoia' ? 12 : 1;
      body = (await mark(p, today, key, target).expect(200)).body;
    }
    expect(body!.complete).toBe(false);
    const day = await readDay(p, today).expect(200);
    expect(day.body.progress.tree.stage).toBe(0);
    // Only the counted (core) items make the day count for the streak.
    expect(day.body.progress.streak).toBe(0);
  });
});
