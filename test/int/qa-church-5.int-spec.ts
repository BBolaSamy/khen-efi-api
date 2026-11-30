import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { ServantPushes } from '../../src/modules/integration/application/servant-pushes';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { FastReminders } from '../../src/modules/notifications/application/fast-reminders';
import { ItemReminders } from '../../src/modules/notifications/application/item-reminders';
import { TreeReminder } from '../../src/modules/progress/application/tree-reminder';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import {
  addDays,
  cairoDayStart,
  cairoToday,
  dateToDay,
  dayToClose,
  dayToDate,
} from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };
type Person = { bearer: string; profileId: string };
type Row = [number, Record<string, number>, boolean];

/**
 * QA scenario C-5: the jobs, run as the scheduler runs them but at chosen instants. Two
 * churches (Church Admin's, and the development church) close several midnights in a row,
 * one of them skipped; the Sunday digest counts each servant's people within his scope; the
 * item, fasting and tree reminders go at the right Cairo hours to the right profiles.
 * Docs: design sections 8 (nightly close), 13 (the jobs table), assumptions 48, 111, 123,
 * 150, 181-184.
 */
describe('QA C-5 the jobs: nightly close, servant digest, reminders', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  const day = (n: number) => addDays(today, n);
  /** That Cairo day at that whole Cairo hour. */
  const at = (d: string, hour: number) => new Date(cairoDayStart(d).getTime() + hour * 3_600_000);
  let class8: string;
  let boys: string;
  let mina: Person;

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
      'people/5514',
      personBody({
        name: 'يوسف ماجد رزق',
        birth_date: '2014-02-02',
        study_year: 8,
        family_ref: 'fam-5',
        phones: { father: ['01222222222'] },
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
    for (const ref of ['5512', '5513', '5514', '5530']) {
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
      permissions: ['view'],
    });
    await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-8',
      scope: { gender: 'female', study_year: null },
      permissions: ['view'],
    });
    await put('assignments/a-950', { kind: 'priest', person_ref: '950' });
    class8 = (
      await stored((tx) => tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-8' } }))
    ).id;
    boys = await servantSession(app, 'uid-900', '900');
    await servantSession(app, 'uid-901', '901');
    await servantSession(app, 'uid-950', '950');
    mina = await join({ name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' });
    await deliverAll();
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, tenant = CHURCH_ID) =>
    asSystem(owner, tenant, fn);
  async function deliverAll() {
    for (let i = 0; i < 6; i++) await app.get(OutboxWorker).drain(500);
  }
  async function join(entry: object): Promise<Person> {
    const guardian = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...entry })
      .expect(200);
    expect(res.body.outcome).toBe('linked');
    return { bearer: guardian.bearer, profileId: res.body.profile_id as string };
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
  /** A child of the development church (a second church on the same server). */
  async function devChild(): Promise<Person> {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'يوحنا شنودة', stage: 'primary', role: 'guardian' })
      .expect(201);
    return { bearer: me.bearer, profileId };
  }
  /** Days already written, as if the profile had used the app since `since` days ago. */
  async function history(tenant: string, profileId: string, since: number, days: Row[]) {
    await stored(async (tx) => {
      const e = await tx.enrollment.findFirstOrThrow({ where: { profileId } });
      await tx.enrollment.updateMany({
        where: { profileId },
        data: { levelSince: dayToDate(day(-since)), startedAt: dayToDate(day(-since)) },
      });
      await tx.dayLog.createMany({
        data: days.map(([n, marks, complete]) => ({
          tenantId: tenant,
          profileId,
          day: dayToDate(day(n)),
          programVersionId: e.programVersionId,
          marks,
          complete,
        })),
      });
    }, tenant);
    await app
      .get(SystemWork)
      .forTenant(tenant, () => app.get(NotebookService).rebuildProgress(tenant, profileId));
  }
  const inboxOf = (profileId: string, kind: string, tenant = CHURCH_ID) =>
    stored(
      (tx) => tx.inboxItem.findMany({ where: { profileId, kind }, orderBy: { createdAt: 'asc' } }),
      tenant,
    );
  const closedThrough = async (profileId: string, tenant = CHURCH_ID) => {
    const p = await stored((tx) => tx.progress.findUniqueOrThrow({ where: { profileId } }), tenant);
    return p.closedThrough ? dateToDay(p.closedThrough) : null;
  };
  const treeState = async (p: Person) =>
    (
      await http(app)
        .get(`/v1/profiles/${p.profileId}/progress`)
        .set('Authorization', p.bearer)
        .expect(200)
    ).body.tree.thirst.state as string;

  it('the midnight run closes the day that just ended, in Cairo time', () => {
    // 23:59 Cairo on the 30th: a run then would close the 29th; at 00:00 the 30th ended.
    expect(dayToClose(new Date('2026-11-30T21:59:00Z'))).toBe('2026-11-29');
    expect(dayToClose(new Date('2026-11-30T22:00:30Z'))).toBe('2026-11-30');
  });

  it('several midnights in two churches, one skipped: every day closes once, progress follows', async () => {
    const yohanna = await devChild();
    await history(CHURCH_ID, mina.profileId, 4, [
      [-4, COMPLETE, true],
      [-3, COMPLETE, true],
      [-1, { prayer_prime: 1 }, false],
    ]);
    await history(DEV_TENANT_ID, yohanna.profileId, 4, [
      [-4, COMPLETE, true],
      [-1, COMPLETE, true],
    ]);
    const close = (through: string) => app.get(NightlyClose).closeThrough(through);

    // The midnight after day -4, then the one after day -3.
    expect((await close(day(-4))).daysClosed).toBe(2);
    expect(await closedThrough(mina.profileId)).toBe(day(-4));
    expect(await closedThrough(yohanna.profileId, DEV_TENANT_ID)).toBe(day(-4));
    expect((await close(day(-3))).daysClosed).toBe(2);
    // The midnight after day -2 never ran (a restart); the next one catches up.
    expect((await close(day(-1))).daysClosed).toBe(4);
    expect((await close(day(-1))).daysClosed).toBe(0);
    expect(await closedThrough(mina.profileId)).toBe(day(-1));
    expect(await closedThrough(yohanna.profileId, DEV_TENANT_ID)).toBe(day(-1));
    // One day.closed per profile and day.
    const closedEvents = await stored((tx) =>
      tx.outbox.findMany({ where: { type: 'day.closed' }, orderBy: { id: 'asc' } }),
    );
    const minaDays = closedEvents
      .map((e) => e.payload as { profile_id: string; day: string; complete: boolean })
      .filter((p) => p.profile_id === mina.profileId);
    expect(minaDays.map((p) => [p.day, p.complete])).toEqual([
      [day(-4), true],
      [day(-3), true],
      [day(-2), false],
      [day(-1), false],
    ]);
    await deliverAll();

    // Mina's tree has been thirsty since the close of day -2, more than a day: wilting. His
    // servant's list says the same, and that he needs encouragement.
    const own = await http(app)
      .get(`/v1/profiles/${mina.profileId}/progress`)
      .set('Authorization', mina.bearer)
      .expect(200);
    expect(own.body).toMatchObject({ streak: 1, complete_days: 2 });
    expect(own.body.tree.thirst.state).toBe('wilting');
    const list = await http(app)
      .get(`/v1/cohorts/${class8}/summary`)
      .set('Authorization', boys)
      .expect(200);
    expect(
      list.body.items.find((i: { person_ref: string }) => i.person_ref === '5512'),
    ).toMatchObject({
      complete_days_7d: 2,
      tree_thirst_state: 'wilting',
      needs_encouragement: true,
    });
    // Yohanna, in the other church, completed yesterday: watered.
    const his = await http(app)
      .get(`/v1/profiles/${yohanna.profileId}/progress`)
      .set('Authorization', yohanna.bearer)
      .expect(200);
    expect(his.body).toMatchObject({ streak: 1, complete_days: 2 });
    expect(his.body.tree.thirst.state).toBe('watered');
  });

  it('the Sunday digest: each servant counts the people of his scope who need encouragement', async () => {
    await join({ name: 'مارينا سامح عزيز', birth_date: '2014-05-05', phone: '01155555555' });
    const youssef = await join({
      name: 'يوسف ماجد رزق',
      birth_date: '2014-02-02',
      phone: '01222222222',
    });
    // Youssef marks today; Mina and Marina are quiet; Bola never activated the app.
    await http(app)
      .post(`/v1/profiles/${youssef.profileId}/days/${today}/marks`)
      .set('Authorization', youssef.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);
    await deliverAll();

    const sent = await app.get(ServantPushes).sundayDigest(new Date());
    expect(sent).toBe(2);
    const digests = await stored((tx) =>
      tx.webhookDelivery.findMany({ where: { type: 'push.send' } }),
    );
    const data = digests
      .map(
        (d) =>
          (d.envelope as { data: { recipients: { uids: string[] }; body: string; code: string } })
            .data,
      )
      .filter((d) => d.code === 'coreFollowUp')
      .map((d) => [d.recipients.uids.join(','), d.body])
      .sort();
    // The boys' servant: Mina (quiet), not Youssef, not Bola. The girls' servant: Marina.
    // The priest gets no digest (assumption 123).
    expect(data).toEqual([
      ['uid-900', '1 في فصولك محتاجين تشجيع'],
      ['uid-901', '1 في فصولك محتاجين تشجيع'],
    ]);
  });

  it('the Sunday digest also counts the people of his scope past 30 days without communion or confession', async () => {
    const youssef = await join({
      name: 'يوسف ماجد رزق',
      birth_date: '2014-02-02',
      phone: '01222222222',
    });
    // Youssef marks today (no encouragement needed) but his last communion is 40 days old;
    // Bola never activated the app and his last confession, from Church Admin, is 45 days old.
    await http(app)
      .post(`/v1/profiles/${youssef.profileId}/days/${today}/marks`)
      .set('Authorization', youssef.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);
    const bola = await profileIdOf('5530');
    await stored((tx) =>
      tx.sacramentEvent.createMany({
        data: [
          {
            tenantId: CHURCH_ID,
            profileId: youssef.profileId,
            kind: 'communion',
            date: dayToDate(day(-40)),
            source: 'self',
          },
          {
            tenantId: CHURCH_ID,
            profileId: bola,
            kind: 'confession',
            date: dayToDate(day(-45)),
            source: 'church_admin',
          },
        ],
      }),
    );
    await deliverAll();

    await app.get(ServantPushes).sundayDigest(new Date());
    const digests = await stored((tx) =>
      tx.webhookDelivery.findMany({ where: { type: 'push.send' } }),
    );
    const data = digests
      .map(
        (d) =>
          (
            d.envelope as {
              data: { recipients: { uids: string[] }; code: string; params: object };
            }
          ).data,
      )
      .filter((d) => d.code === 'coreFollowUp')
      .map((d) => [d.recipients.uids.join(','), d.params]);
    // Design section 8, "Confession and communion": "The servant's digest shows those past
    // 30 days." The boys' servant: Mina is quiet (1); Youssef and Bola are past 30 days (2).
    expect(data).toEqual([['uid-900', { count: 1, sacraments_count: 2 }]]);
  });

  it('item reminders, hour by hour: what is still open, at the time each profile chose', async () => {
    const remind = (hour: number) => app.get(ItemReminders).remind(at(today, hour));
    const items = async (profileId: string) =>
      (await inboxOf(profileId, 'item_reminder')).map((i) => (i.data as { items: string }).items);
    const servant = await profileIdOf('900');
    // Mina prays prime early, moves compline to 20:00, and turns the Bible reminder off.
    await http(app)
      .post(`/v1/profiles/${mina.profileId}/days/${today}/marks`)
      .set('Authorization', mina.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);
    await http(app)
      .put(`/v1/profiles/${mina.profileId}/item-reminders`)
      .set('Authorization', mina.bearer)
      .send({
        op_id: randomUUID(),
        items: [
          { key: 'prayer_compline', enabled: true, time: '20:00' },
          { key: 'bible', enabled: false },
        ],
      })
      .expect(200);

    await remind(6);
    await remind(6); // the same hour twice: one reminder
    expect(await items(mina.profileId)).toEqual([]);
    expect(await items(servant)).toEqual(['prayer_prime']);
    await remind(19);
    expect(await items(mina.profileId)).toEqual([]);
    await remind(20);
    await remind(21);
    await remind(23);
    expect(await items(mina.profileId)).toEqual(['prayer_compline', 'prayer_midnight']);
    await deliverAll();
    // The servant's own reminder goes to Church Admin as push.send (design section 12:
    // "including the servant's own reading reminder").
    const relayed = await stored((tx) =>
      tx.webhookDelivery.findMany({ where: { type: 'push.send' } }),
    );
    const toServant = relayed
      .map(
        (d) =>
          (
            d.envelope as {
              data: { recipients: { uids: string[] }; params: { profile_id?: string } };
            }
          ).data,
      )
      .filter((d) => d.params.profile_id === servant);
    expect(toServant.length).toBeGreaterThanOrEqual(1);
    expect(toServant.every((d) => d.recipients.uids.join() === 'uid-900')).toBe(true);
  });

  it('reminders are not written for a person nobody opens yet', async () => {
    // Bola is in Church Admin and enrolled, but no account opens his profile: there is no
    // one to remind (as encouragement reasons: "nobody opens the profile yet: there is no one
    // to encourage"). His inbox must not fill with reminders a guardian would find later.
    const bola = await profileIdOf('5530');
    await app.get(ItemReminders).remind(at(today, 6));
    await app.get(FastReminders).remind(at('2026-11-24', 7));
    await deliverAll();
    await expect(stored((tx) => tx.inboxItem.count({ where: { profileId: bola } }))).resolves.toBe(
      0,
    );
  });

  it('fasting reminders: the eve of a big fast and a Wednesday, at the hour each chose, in both churches', async () => {
    const yohanna = await devChild();
    const marina = await join({
      name: 'مارينا سامح عزيز',
      birth_date: '2014-05-05',
      phone: '01155555555',
    });
    // Marina wants it at 08:00.
    await http(app)
      .put(`/v1/profiles/${marina.profileId}/notification-prefs`)
      .set('Authorization', marina.bearer)
      .send({
        op_id: randomUUID(),
        items: [{ kind: 'fast_reminder', enabled: true, time: '08:00' }],
      })
      .expect(200);
    const fasts = (profileId: string, tenant = CHURCH_ID) =>
      inboxOf(profileId, 'fast_reminder', tenant).then((rows) => rows.map((r) => r.data));

    // 24 November 2026, the eve of the Nativity fast (assumption 181).
    const eve = '2026-11-24';
    await app.get(FastReminders).remind(at(eve, 6));
    expect(await fasts(mina.profileId)).toEqual([]);
    await app.get(FastReminders).remind(at(eve, 7));
    await app.get(FastReminders).remind(at(eve, 7));
    expect(await fasts(mina.profileId)).toEqual([{ day: eve, fast: 'Christmas' }]);
    expect(await fasts(yohanna.profileId, DEV_TENANT_ID)).toEqual([
      { day: eve, fast: 'Christmas' },
    ]);
    expect(await fasts(marina.profileId)).toEqual([]);
    await app.get(FastReminders).remind(at(eve, 8));
    expect(await fasts(marina.profileId)).toEqual([{ day: eve, fast: 'Christmas' }]);
    // Inside the fast, a Wednesday is not reminded (assumption 182).
    expect(await app.get(FastReminders).remind(at('2026-12-02', 7))).toBe(0);

    // Mina turns them off; on a Wednesday outside any big fast only the others get one.
    await http(app)
      .put(`/v1/profiles/${mina.profileId}/notification-prefs`)
      .set('Authorization', mina.bearer)
      .send({ op_id: randomUUID(), items: [{ kind: 'fast_reminder', enabled: false }] })
      .expect(200);
    await app.get(FastReminders).remind(at('2026-10-14', 7));
    expect(await fasts(mina.profileId)).toEqual([{ day: eve, fast: 'Christmas' }]);
    expect(
      (await fasts(yohanna.profileId, DEV_TENANT_ID)).map((d) => (d as { day: string }).day),
    ).toEqual([eve, '2026-10-14']);
  });

  it('the 20:00 tree reminder: to a tree on its last day, not to one watered yesterday', async () => {
    const youssef = await join({
      name: 'يوسف ماجد رزق',
      birth_date: '2014-02-02',
      phone: '01222222222',
    });
    // Mina planted a tree 8 days ago and missed every day since: today is its last day.
    await history(CHURCH_ID, mina.profileId, 8, [[-8, COMPLETE, true]]);
    // Youssef completed every day of the week, yesterday too; today is still open.
    await history(
      CHURCH_ID,
      youssef.profileId,
      7,
      [-7, -6, -5, -4, -3, -2, -1].map((n): Row => [n, COMPLETE, true]),
    );
    await app.get(NightlyClose).closeThrough(day(-1));
    await deliverAll();
    expect(await treeState(mina)).toBe('last_day');
    expect(await treeState(youssef)).toBe('watered');

    await app.get(TreeReminder).remind(at(today, 20));
    await deliverAll();
    expect(await inboxOf(mina.profileId, 'tree_reminder')).toHaveLength(1);
    // Design section 13, the jobs table: "A notification to whoever is on the tree's last
    // day and has not marked today." Youssef's tree drank yesterday.
    expect(await inboxOf(youssef.profileId, 'tree_reminder')).toHaveLength(0);
  });
});
