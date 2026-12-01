import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

/**
 * QA scenario C-2: a servant, his service leader and the priest in Church Admin (design
 * section 12 part C, section 9). A mixed class of second prep with a boys' servant (view and
 * set_rule) and a girls' servant (view), a service leader with follow_servants, the priest.
 * A week of Mina's notebook is read through every follower route and checked value by value;
 * the rule and the level are changed; encouragement is sent; access_log is checked.
 */
describe('QA C-2 servants, the leader and the priest follow their people', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  const day = (n: number) => addDays(today, n);
  let class8: string;
  let service: string;
  let boysServant: string;
  let girlsServant: string;
  let leader: string;
  let priest: string;
  let mina: { bearer: string; profileId: string };
  let marina: { bearer: string; profileId: string };

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object, status = 200) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(status);
    await put('cohorts/svc-prep', { name: 'خدمة إعدادي', kind: 'service' });
    await put('cohorts/class-8', {
      name: 'تانية إعدادي',
      kind: 'class',
      parent_ref: 'svc-prep',
      study_year: 8,
    });
    await put('cohorts/class-9', {
      name: 'تالتة إعدادي',
      kind: 'class',
      parent_ref: 'svc-prep',
      study_year: 9,
    });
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
        phones: {},
      }),
    );
    await put(
      'people/5520',
      personBody({
        name: 'يوسف ماجد رزق',
        birth_date: '2013-02-02',
        study_year: 9,
        family_ref: 'fam-5',
        phones: {},
      }),
    );
    for (const [ref, name] of [
      ['900', 'بيشوي سمير حنا'],
      ['901', 'مرقس فادي سليم'],
      ['902', 'مجدي فؤاد عطية'],
      ['903', 'رامي نبيل جرجس'],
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
    await put('assignments/m-5520', {
      kind: 'membership',
      person_ref: '5520',
      cohort_ref: 'class-9',
    });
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
      permissions: ['view'],
    });
    await put('assignments/a-902', {
      kind: 'servant',
      person_ref: '902',
      cohort_ref: 'svc-prep',
      permissions: ['follow_servants'],
    });
    await put('assignments/a-950', { kind: 'priest', person_ref: '950' });
    class8 = await cohortId('class-8');
    service = await cohortId('svc-prep');
    boysServant = await servantSession(app, 'uid-900', '900');
    girlsServant = await servantSession(app, 'uid-901', '901');
    leader = await servantSession(app, 'uid-902', '902');
    priest = await servantSession(app, 'uid-950', '950');
    mina = await join({ name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' });
    marina = await join({
      name: 'مارينا سامح عزيز',
      birth_date: '2014-05-05',
      phone: '01155555555',
    });
    await deliverAll();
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
  async function profileIdOf(personRef: string) {
    return (
      await stored((tx) =>
        tx.profile.findUniqueOrThrow({
          where: { tenantId_personRef: { tenantId: CHURCH_ID, personRef } },
        }),
      )
    ).id;
  }
  async function deliverAll() {
    for (let i = 0; i < 5; i++) await app.get(OutboxWorker).drain(500);
  }
  async function join(entry: object) {
    const guardian = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...entry })
      .expect(200);
    expect(res.body.outcome).toBe('linked');
    return { bearer: guardian.bearer, profileId: res.body.profile_id as string };
  }
  const mark = (
    p: { bearer: string; profileId: string },
    item: string,
    value: number,
    on = today,
  ) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/days/${on}/marks`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), item, value })
      .expect(200);
  const get = (bearer: string, path: string) => http(app).get(path).set('Authorization', bearer);
  const inbox = async (p: { bearer: string; profileId: string }) =>
    (await get(p.bearer, `/v1/profiles/${p.profileId}/inbox`).expect(200)).body.items as {
      kind: string;
      title: string;
      body: string;
    }[];

  /**
   * Mina's last week, as if he had used the app since six days ago: three complete days,
   * a day with prime only, a day with nothing, a complete yesterday. The nightly close then
   * closes those days, as it would have each midnight.
   */
  async function minaHistory() {
    await stored(async (tx) => {
      const e = await tx.enrollment.findFirstOrThrow({ where: { profileId: mina.profileId } });
      await tx.enrollment.updateMany({
        where: { profileId: mina.profileId },
        data: { levelSince: dayToDate(day(-6)), startedAt: dayToDate(day(-6)) },
      });
      const rows: [number, Record<string, number>, boolean][] = [
        [-6, COMPLETE, true],
        [-5, COMPLETE, true],
        [-4, COMPLETE, true],
        [-3, { prayer_prime: 1 }, false],
        [-1, COMPLETE, true],
      ];
      await tx.dayLog.createMany({
        data: rows.map(([n, marks, complete]) => ({
          tenantId: CHURCH_ID,
          profileId: mina.profileId,
          day: dayToDate(day(n)),
          programVersionId: e.programVersionId,
          marks,
          complete,
        })),
      });
    });
    await app
      .get(SystemWork)
      .forTenant(CHURCH_ID, () =>
        app.get(NotebookService).rebuildProgress(CHURCH_ID, mina.profileId),
      );
    await app.get(NightlyClose).closeThrough(day(-1));
    await deliverAll();
  }

  it("a week of Mina's notebook, read by his servant through every route, value by value", async () => {
    await minaHistory();
    await mark(mina, 'prayer_prime', 1);
    const sacraments = await integrationPut(app, 'people/5512/sacraments', {
      sacraments: [
        { kind: 'communion', date: day(-10) },
        { kind: 'confession', date: day(-20) },
      ],
    }).expect(200);
    expect(sacraments.body).toEqual({ person_ref: '5512', added: 2, waiting: false });
    await deliverAll();

    // The class list: the boys only (Mina, and Bola who has not activated the app).
    const summary = await get(boysServant, `/v1/cohorts/${class8}/summary`).expect(200);
    expect(summary.body.day).toBe(today);
    expect(summary.body.items).toEqual([
      {
        person_ref: '5512',
        linked: true,
        marked_today: true,
        complete_days_7d: 4,
        streak: 2,
        level: 1,
        part: 1,
        needs_encouragement: false,
        tree_thirst_state: 'watered',
        last_communion: day(-10),
      },
      expect.objectContaining({
        person_ref: '5530',
        linked: false,
        marked_today: false,
        complete_days_7d: 0,
        needs_encouragement: false,
      }),
    ]);
    // The same numbers the owner sees on his home screen.
    const own = await get(mina.bearer, `/v1/profiles/${mina.profileId}/progress`).expect(200);
    expect(own.body).toMatchObject({
      streak: 2,
      longest_streak: 4,
      level: 1,
      part: 1,
      complete_days: 4,
    });

    // The person page.
    const person = await get(boysServant, '/v1/people/5512/summary').expect(200);
    expect(person.body).toEqual({
      person_ref: '5512',
      linked: true,
      stage: 'prep',
      level: 1,
      part: 1,
      streak: 2,
      longest_streak: 4,
      tree: {
        stage: own.body.tree.stage,
        thirsty: false,
        thirst_state: 'watered',
        thirst_level: 1,
      },
      complete_days_7d: 4,
      complete_days_30d: 4,
      medals: 0,
      last_confession: day(-20),
      last_communion: day(-10),
      needs_encouragement: false,
      contact: { birth_date: '2015-03-14', phone: null, father_phone: null, mother_phone: null },
    });

    // «آخر ٧ أيام» and one day, read-only.
    const week = await get(boysServant, `/v1/people/5512/days?from=${day(-6)}&to=${today}`).expect(
      200,
    );
    expect(week.body.items).toEqual([
      { day: day(-6), complete: true, marked: true },
      { day: day(-5), complete: true, marked: true },
      { day: day(-4), complete: true, marked: true },
      { day: day(-3), complete: false, marked: true },
      { day: day(-2), complete: false, marked: false },
      { day: day(-1), complete: true, marked: true },
      { day: today, complete: false, marked: true },
    ]);
    const yesterday = await get(boysServant, `/v1/people/5512/days/${day(-1)}`).expect(200);
    expect(yesterday.body).toMatchObject({ day: day(-1), editable: false, complete: true });
    expect(yesterday.body.items).toContainEqual(
      expect.objectContaining({ key: 'bible', value: 2 }),
    );
    await get(boysServant, `/v1/people/5512/days/${day(1)}`).expect(422);

    // His medals, the same as the owner's.
    const medals = await get(boysServant, '/v1/people/5512/medals').expect(200);
    const ownMedals = await get(mina.bearer, `/v1/profiles/${mina.profileId}/medals`).expect(200);
    expect(medals.body.earned).toEqual([]);
    const progressOf = (body: { locked: { key: string; progress: unknown }[] }) =>
      Object.fromEntries(body.locked.map((m) => [m.key, m.progress]));
    expect(progressOf(medals.body)).toEqual(progressOf(ownMedals.body));
    expect(progressOf(medals.body).complete_10).toEqual({ value: 4, goal: 10 });

    // The girls' servant sees Marina only, and cannot open Mina.
    const girls = await get(girlsServant, `/v1/cohorts/${class8}/summary`).expect(200);
    expect(girls.body.items.map((i: { person_ref: string }) => i.person_ref)).toEqual(['5513']);
    await get(girlsServant, '/v1/people/5512/summary').expect(403);
    await get(girlsServant, `/v1/people/5512/days/${today}`).expect(403);

    // Every read of Mina by his servant is in access_log; the refused ones are not.
    const log = await stored((tx) =>
      tx.accessLog.findMany({ where: { profileId: mina.profileId }, orderBy: { at: 'asc' } }),
    );
    const servantProfile = await profileIdOf('900');
    expect(log.every((r) => r.readerProfileId === servantProfile)).toBe(true);
    expect(log.map((r) => r.what)).toEqual(['cohort_summary', 'summary', 'days', 'day', 'medals']);

    // Mina sees who follows him: the priest and his class servant (not the girls' servant,
    // not the leader, who follows servants only), with the last time each looked.
    const followers = await get(mina.bearer, `/v1/profiles/${mina.profileId}/followers`).expect(
      200,
    );
    expect(followers.body.items).toEqual([
      {
        name: 'أبونا يوحنا فايز',
        role: 'priest',
        permissions: ['set_rule', 'view'],
        last_viewed_at: null,
      },
      {
        name: 'بيشوي سمير حنا',
        role: 'servant',
        permissions: ['set_rule', 'view'],
        last_viewed_at: expect.any(String),
      },
    ]);
  });

  it('the rule and the level: who may, from which date, and the owner is told', async () => {
    const allWeek = (items: { key: string; target: number }[]) =>
      Array.from({ length: 7 }, (_, weekday) => ({ weekday, items }));
    const putRule = (bearer: string, ref: string, body: object) =>
      http(app)
        .put(`/v1/people/${ref}/rule`)
        .set('Authorization', bearer)
        .send({ op_id: randomUUID(), ...body });
    const rule = allWeek([
      { key: 'prayer_prime', target: 1 },
      { key: 'bible', target: 1 },
    ]);

    // View only, outside the scope, or a leader: 403. A start in the past: 422.
    await putRule(girlsServant, '5513', { effective_date: today, weekdays: rule }).expect(403);
    await putRule(boysServant, '5513', { effective_date: today, weekdays: rule }).expect(403);
    await putRule(leader, '5512', { effective_date: today, weekdays: rule }).expect(403);
    const past = await putRule(boysServant, '5512', {
      effective_date: day(-1),
      weekdays: rule,
    }).expect(422);
    expect(past.body.error.code).toBe('validation_failed');

    // From today: Mina's day follows it at once.
    const set = await putRule(boysServant, '5512', {
      effective_date: today,
      weekdays: rule,
    }).expect(200);
    expect(set.body).toMatchObject({
      source: 'personal',
      effective_date: today,
      set_by: { kind: 'account', name: 'بيشوي سمير حنا' },
    });
    await mark(mina, 'prayer_prime', 1);
    const done = await mark(mina, 'bible', 1);
    expect(done.body.items.map((i: { key: string }) => i.key)).toEqual(['prayer_prime', 'bible']);
    expect(done.body.complete).toBe(true);
    const ownRule = await get(mina.bearer, `/v1/profiles/${mina.profileId}/rule`).expect(200);
    expect(ownRule.body).toMatchObject({ source: 'personal', effective_date: today });

    // The level by hand: the new part counts from tomorrow.
    await http(app)
      .put('/v1/people/5513/level')
      .set('Authorization', girlsServant)
      .send({ op_id: randomUUID(), level: 2, part: 1 })
      .expect(403);
    const level = await http(app)
      .put('/v1/people/5512/level')
      .set('Authorization', boysServant)
      .send({ op_id: randomUUID(), level: 2, part: 1 })
      .expect(200);
    expect(level.body).toEqual({
      level: 2,
      part: 1,
      level_since: day(1),
      complete_days: 0,
      days_needed: expect.any(Number),
    });
    const own = await get(mina.bearer, `/v1/profiles/${mina.profileId}/progress`).expect(200);
    expect(own.body).toMatchObject({ level: 2, part: 1, complete_days: 0 });
    await deliverAll();
    const kinds = (await inbox(mina)).map((i) => i.kind);
    expect(kinds).toEqual(expect.arrayContaining(['rule_changed', 'level_changed']));
    await expect(
      stored((tx) =>
        tx.accessLog.findMany({
          where: { profileId: mina.profileId, what: { in: ['rule_change', 'level_change'] } },
          select: { what: true, detail: true },
          orderBy: { at: 'asc' },
        }),
      ),
    ).resolves.toEqual([
      { what: 'rule_change', detail: today },
      { what: 'level_change', detail: '2.1' },
    ]);

    // The priest sets a servant's rule; the leader may read it but not set it.
    await putRule(priest, '900', {
      effective_date: today,
      weekdays: allWeek([{ key: 'bible', target: 3 }]),
    }).expect(200);
    const read = await get(leader, '/v1/people/900/rule').expect(200);
    expect(read.body).toMatchObject({ source: 'personal', set_by: { name: 'أبونا يوحنا فايز' } });
    await putRule(leader, '900', { effective_date: today, weekdays: rule }).expect(403);

    // An approved user with no assignment follows nobody.
    const nobody = await servantSession(app, 'uid-903', '903');
    expect((await get(nobody, '/v1/cohorts').expect(200)).body.items).toEqual([]);
    await get(nobody, '/v1/people/5512/summary').expect(403);
  });

  it('encouragement: named people or all who need it, skipped ones reported, five a day', async () => {
    const encourage = (body: object, op = randomUUID()) =>
      http(app)
        .post(`/v1/cohorts/${class8}/encourage`)
        .set('Authorization', boysServant)
        .send({ op_id: op, ...body });
    const named = await encourage({
      person_refs: ['5512', '5513', '5530', '5599'],
      text: 'وحشتنا يا بطل',
    }).expect(200);
    expect(named.body).toEqual({
      sent: ['5512'],
      skipped: [
        { person_ref: '5513', reason: 'outside_assignment' },
        { person_ref: '5530', reason: 'not_linked' },
        { person_ref: '5599', reason: 'outside_assignment' },
      ],
    });
    // Mina linked today and has not marked: he needs encouragement; Bola is not linked.
    const needing = await encourage({ all_needing: true }).expect(200);
    expect(needing.body).toEqual({ sent: ['5512'], skipped: [] });
    await deliverAll();
    const got = (await inbox(mina)).filter((i) => i.kind === 'encouragement');
    expect(got.map((i) => i.body).sort()).toEqual(
      [
        'مينا، وحشتنا يا بطل — بيشوي سمير حنا',
        'مينا، خادمك بيشجعك: كمل يا بطل — بيشوي سمير حنا',
      ].sort(),
    );
    expect((await inbox(marina)).filter((i) => i.kind === 'encouragement')).toEqual([]);

    // Too long a text is refused before anything is sent.
    await encourage({ person_refs: ['5512'], text: 'ا'.repeat(201) }).expect(422);
    // Five sends a day (assumption 130): three more, then the sixth is refused.
    for (let i = 0; i < 3; i++) await encourage({ person_refs: ['5512'] }).expect(200);
    const sixth = await encourage({ person_refs: ['5512'] }).expect(429);
    expect(sixth.body.error.code).toBe('rate_limited');
    // Another class: 403.
    await http(app)
      .post(`/v1/cohorts/${await cohortId('class-9')}/encourage`)
      .set('Authorization', boysServant)
      .send({ op_id: randomUUID(), all_needing: true })
      .expect(403);
  });

  it('a retry of an encouragement already sent (same op_id) answers its first result, even at the limit', async () => {
    const encourage = (op: string) =>
      http(app)
        .post(`/v1/cohorts/${class8}/encourage`)
        .set('Authorization', boysServant)
        .send({ op_id: op, person_refs: ['5512'], text: 'مستنيينك' });
    const first = randomUUID();
    const answer = await encourage(first).expect(200);
    for (let i = 0; i < 4; i++) await encourage(randomUUID()).expect(200);
    await encourage(randomUUID()).expect(429);
    // api-conventions: "Repeating a request with the same op_id returns the first result and
    // changes nothing." The app resends it after a lost answer.
    const retry = await encourage(first);
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(answer.body);
  });

  it('the service leader follows the servants of his service, and only them; so does the priest', async () => {
    const cohorts = await get(leader, '/v1/cohorts').expect(200);
    expect(cohorts.body.items).toEqual([
      {
        id: `servants-${service}`,
        ref: 'svc-prep:servants',
        name: 'خدام خدمة إعدادي',
        kind: 'servants',
        parent_ref: 'svc-prep',
        study_year: null,
        deleted: false,
        updated_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      },
    ]);
    const servants = await get(leader, `/v1/cohorts/servants-${service}/summary`).expect(200);
    expect(servants.body.items).toEqual([
      expect.objectContaining({ person_ref: '900', linked: true }),
      expect.objectContaining({ person_ref: '901', linked: true }),
    ]);
    const bishoy = await get(leader, '/v1/people/900/summary').expect(200);
    expect(bishoy.body).toMatchObject({ person_ref: '900', linked: true, stage: 'servant' });
    await get(leader, '/v1/people/900/rule').expect(200);
    // He follows no makhdoum and no class summary (assumption 85).
    await get(leader, '/v1/people/5512/summary').expect(403);
    await get(leader, `/v1/cohorts/${class8}/summary`).expect(403);

    // The priest gets every cohort and the servants of the service, the leader among them.
    const all = await get(priest, '/v1/cohorts').expect(200);
    expect(all.body.items.map((c: { ref: string }) => c.ref).sort()).toEqual(
      ['class-8', 'class-9', 'svc-prep', 'svc-prep:servants'].sort(),
    );
    const priestView = await get(priest, `/v1/cohorts/servants-${service}/summary`).expect(200);
    expect(priestView.body.items.map((i: { person_ref: string }) => i.person_ref)).toEqual([
      '900',
      '901',
      '902',
    ]);

    // Bishoy sees who follows his own notebook: the priest and his service leader.
    const own = await get(boysServant, '/v1/profiles').expect(200);
    const bishoyProfile = own.body.items[0].id as string;
    const followers = await get(boysServant, `/v1/profiles/${bishoyProfile}/followers`).expect(200);
    expect(followers.body.items).toEqual([
      {
        name: 'أبونا يوحنا فايز',
        role: 'priest',
        permissions: ['set_rule', 'view'],
        last_viewed_at: expect.any(String),
      },
      {
        name: 'مجدي فؤاد عطية',
        role: 'service_leader',
        permissions: ['view'],
        last_viewed_at: expect.any(String),
      },
    ]);
    const leaderProfile = await profileIdOf('902');
    await expect(
      stored((tx) =>
        tx.accessLog.findMany({
          where: { profileId: bishoyProfile, readerProfileId: leaderProfile },
          select: { what: true },
          orderBy: { at: 'asc' },
        }),
      ),
    ).resolves.toEqual([{ what: 'cohort_summary' }, { what: 'summary' }, { what: 'rule' }]);
  });
});
