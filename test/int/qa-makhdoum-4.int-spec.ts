import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { NotebookService } from '../../src/modules/notebook';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { FastReminders } from '../../src/modules/notifications/application/fast-reminders';
import { ItemReminders } from '../../src/modules/notifications/application/item-reminders';
import {
  PUSH_TRANSPORT,
  PushTransport,
} from '../../src/modules/notifications/infra/push-transport';
import { TreeReminder } from '../../src/modules/progress/application/tree-reminder';
import { SystemWork } from '../../src/platform/database/system-work';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoHour, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';
const HOUR = 3_600_000;
const CORE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

/**
 * QA, the makhdoum app's notifications: preferences, the inbox, item reminders through the day,
 * the tree reminder, the fasting reminders on the Coptic calendar, medal and level
 * notifications after the outbox, and what reaches the phone.
 */
describe('QA makhdoum app: notifications', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let sent: { tokens: string[]; title: string; body: string; data: Record<string, string> }[];
  const today = cairoToday();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    const transport = app.get<PushTransport>(PUSH_TRANSPORT, { strict: false });
    jest.spyOn(transport, 'send').mockImplementation((tokens, message) => {
      sent.push({ tokens, ...message });
      return Promise.resolve({ deadTokens: [] });
    });
  });

  beforeEach(async () => {
    sent = [];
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
  /** That Cairo hour of that day, also on the days Egypt moves its clocks. */
  const at = (day: string, hour: number) => {
    const want = `${String(hour).padStart(2, '0')}:00`;
    for (let h = hour - 4; h <= hour + 4; h++) {
      const t = new Date(Date.parse(`${day}T00:00:00Z`) + h * HOUR);
      if (cairoToday(t) === day && cairoHour(t) === want) return t;
    }
    throw new Error(`no ${want} on ${day}`);
  };
  const drain = () => app.get(OutboxWorker).drain(1000);

  async function mina() {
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
    await drain();
    return { bearer: mother.bearer, profileId: res.body.profile_id as string };
  }
  type Person = Awaited<ReturnType<typeof mina>>;

  const inbox = async (p: Person, query = '') =>
    (
      await http(app)
        .get(`/v1/profiles/${p.profileId}/inbox${query}`)
        .set('Authorization', p.bearer)
        .expect(200)
    ).body as {
      items: {
        id: string;
        kind: string;
        title: string;
        body: string;
        data: Record<string, string>;
        read_at: string | null;
      }[];
      next_cursor: string | null;
    };
  const kinds = async (p: Person) => (await inbox(p)).items.map((i) => i.kind);
  const mark = (p: Person, item: string, value: number, day = today) =>
    http(app)
      .post(`/v1/profiles/${p.profileId}/days/${day}/marks`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), item, value })
      .expect(200);
  const setPrefs = (p: Person, items: object[]) =>
    http(app)
      .put(`/v1/profiles/${p.profileId}/notification-prefs`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), items });
  async function history(p: Person, days: { ago: number; complete: boolean }[]) {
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
          marks: d.complete ? CORE : { prayer_prime: 1 },
          complete: d.complete,
          itemsDone: d.complete ? 3 : 1,
        })),
      });
    });
    await inSystem(() => app.get(NotebookService).rebuildProgress(CHURCH_ID, p.profileId));
  }

  it('preferences: every kind on by default with its hour; moved, turned off, and refused when wrong', async () => {
    const p = await mina();
    const prefs = await http(app)
      .get(`/v1/profiles/${p.profileId}/notification-prefs`)
      .set('Authorization', p.bearer)
      .expect(200);
    const byKind = new Map(
      (prefs.body.items as { kind: string; enabled: boolean; time: string | null }[]).map((i) => [
        i.kind,
        i,
      ]),
    );
    expect([...byKind.values()].every((i) => i.enabled)).toBe(true);
    expect(byKind.get('tree_reminder')?.time).toBe('20:00');
    expect(byKind.get('communion_reminder')?.time).toBe('12:00');
    expect(byKind.get('confession_reminder')?.time).toBe('12:00');
    expect(byKind.get('fast_reminder')?.time).toBe('07:00');
    expect(byKind.get('medal')?.time).toBeNull();
    for (const k of [
      'level_up',
      'link',
      'encouragement',
      'item_reminder',
      'library',
      'edit_request',
    ]) {
      expect(byKind.has(k)).toBe(true);
    }

    const changed = await setPrefs(p, [
      { kind: 'tree_reminder', enabled: true, time: '21:00' },
      { kind: 'medal', enabled: false },
    ]).expect(200);
    const after = new Map(
      (changed.body.items as { kind: string; enabled: boolean; time: string | null }[]).map((i) => [
        i.kind,
        i,
      ]),
    );
    expect(after.get('tree_reminder')).toEqual({
      kind: 'tree_reminder',
      enabled: true,
      time: '21:00',
    });
    expect(after.get('medal')).toEqual({ kind: 'medal', enabled: false, time: null });
    await setPrefs(p, [{ kind: 'medal', enabled: true, time: '09:00' }]).expect(422);
    await setPrefs(p, [{ kind: 'gossip', enabled: true }]).expect(422);
    await setPrefs(p, [{ kind: 'tree_reminder', enabled: true, time: '21:30' }]).expect(422);
  });

  it('the inbox: newest first, a page at a time, read once; the medals of one day are one push', async () => {
    const p = await mina();
    await http(app)
      .post('/v1/devices')
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), push_token: `fcm-${'b'.repeat(60)}`, platform: 'android' })
      .expect(200);
    // Nine complete days behind him: the tenth today brings two medals at once.
    await history(
      p,
      Array.from({ length: 9 }, (_, i) => ({ ago: i + 1, complete: true })),
    );
    for (const [item, v] of Object.entries(CORE)) await mark(p, item, v);
    await drain();
    const page = await inbox(p);
    const medal = page.items.filter((i) => i.kind === 'medal');
    // The medals of one day are one notification, with the group's text.
    expect(medal).toHaveLength(1);
    expect(medal[0]!.data.medal_keys!.split(',').sort()).toEqual(['complete_10', 'streak_7']);
    expect(medal[0]!.title).toBe('مينا');
    expect(medal[0]!.body).toBe('مينا، مبروك! كسبت 2 ميداليات جديدة النهارده');
    // And one push for it, to his mother's phone, opening Mina's profile.
    const medalPushes = sent.filter((s) => s.data.kind === 'medal');
    expect(medalPushes).toHaveLength(1);
    expect(medalPushes[0]).toMatchObject({
      tokens: [`fcm-${'b'.repeat(60)}`],
      title: 'مينا',
      data: { profile_id: p.profileId, kind: 'medal', inbox_item_id: medal[0]!.id },
    });

    // Paging: one at a time, newest first.
    const first = await inbox(p, '?limit=1');
    expect(first.items).toHaveLength(1);
    expect(first.next_cursor).toBe(first.items[0]!.id);
    const second = await inbox(p, `?limit=1&cursor=${first.next_cursor}`);
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
    expect(second.items[0]!.id < first.items[0]!.id).toBe(true);

    // Read.
    const read = await http(app)
      .post(`/v1/profiles/${p.profileId}/inbox/${medal[0]!.id}/read`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID() })
      .expect(200);
    expect(read.body.read_at).toEqual(expect.any(String));
    const again = await http(app)
      .post(`/v1/profiles/${p.profileId}/inbox/${medal[0]!.id}/read`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID() })
      .expect(200);
    expect(again.body.read_at).toBe(read.body.read_at);
    await http(app)
      .post(`/v1/profiles/${p.profileId}/inbox/${randomUUID()}/read`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID() })
      .expect(404);
  });

  it('the inbox refuses a cursor that is not an inbox item id with 422, not a server error', async () => {
    const p = await mina();
    const res = await http(app)
      .get(`/v1/profiles/${p.profileId}/inbox?cursor=not-an-id`)
      .set('Authorization', p.bearer);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
  });

  it('item reminders through the day: only the unfinished items whose hour has come', async () => {
    const p = await mina();
    const list = await http(app)
      .get(`/v1/profiles/${p.profileId}/item-reminders`)
      .set('Authorization', p.bearer)
      .expect(200);
    const times = Object.fromEntries(
      (list.body.items as { key: string; time: string | null }[]).map((i) => [i.key, i.time]),
    );
    expect(times).toEqual({
      prayer_prime: '06:00',
      prayer_terce: '09:00',
      prayer_sext: '12:00',
      prayer_none: '15:00',
      prayer_vespers: '17:00',
      prayer_compline: '19:00',
      prayer_midnight: '23:00',
      bible: '21:00',
      jesus_prayer: null,
      metanoia: null,
      fasting: null,
    });
    // He moves the Bible to 22:00 and turns terce off.
    const set = await http(app)
      .put(`/v1/profiles/${p.profileId}/item-reminders`)
      .set('Authorization', p.bearer)
      .send({
        op_id: randomUUID(),
        items: [
          { key: 'bible', enabled: true, time: '22:00' },
          { key: 'prayer_terce', enabled: false },
        ],
      })
      .expect(200);
    const moved = new Map(
      (set.body.items as { key: string; enabled: boolean; time: string | null }[]).map((i) => [
        i.key,
        i,
      ]),
    );
    expect(moved.get('bible')).toMatchObject({
      enabled: true,
      time: '22:00',
      default_time: '21:00',
    });
    expect(moved.get('prayer_terce')).toMatchObject({ enabled: false });
    await http(app)
      .put(`/v1/profiles/${p.profileId}/item-reminders`)
      .set('Authorization', p.bearer)
      .send({ op_id: randomUUID(), items: [{ key: 'psalm', enabled: true }] })
      .expect(422);

    const remindAt = async (hour: number) => {
      await app.get(ItemReminders).remind(at(today, hour));
      await drain();
    };
    const reminded = async () =>
      (await inbox(p)).items.filter((i) => i.kind === 'item_reminder').map((i) => i.data.items);

    await remindAt(6);
    expect(await reminded()).toEqual(['prayer_prime']);
    await remindAt(9); // terce is off
    expect(await reminded()).toEqual(['prayer_prime']);
    // He prays the sixth hour before noon: nothing at 12:00.
    await mark(p, 'prayer_sext', 1);
    await remindAt(12);
    expect(await reminded()).toEqual(['prayer_prime']);
    await remindAt(21); // the Bible moved to 22:00
    expect(await reminded()).toEqual(['prayer_prime']);
    await remindAt(22);
    expect(await reminded()).toEqual(['bible', 'prayer_prime']);
    // The same hour run twice sends nothing twice.
    await remindAt(22);
    expect(await reminded()).toEqual(['bible', 'prayer_prime']);
    // Every item reminder off at once.
    await setPrefs(p, [{ kind: 'item_reminder', enabled: false }]).expect(200);
    await remindAt(23);
    expect(await reminded()).toEqual(['bible', 'prayer_prime']);
  });

  it('the tree reminder goes to a tree on its last day at his hour, and not to one that drank today', async () => {
    const p = await mina();
    // Complete eight days ago, then seven days missed and closed: today is its last day.
    await history(p, [{ ago: 8, complete: true }]);
    await app.get(NightlyClose).closeThrough(addDays(today, -1));
    await setPrefs(p, [{ kind: 'tree_reminder', enabled: true, time: '21:00' }]).expect(200);
    await app.get(TreeReminder).remind(at(today, 20));
    await drain();
    expect(await kinds(p)).not.toContain('tree_reminder');
    await app.get(TreeReminder).remind(at(today, 21));
    await drain();
    expect((await inbox(p)).items.filter((i) => i.kind === 'tree_reminder')).toEqual([
      expect.objectContaining({ title: 'مينا', data: { day: today } }),
    ]);

    // His sister completed today: no reminder for her.
    const done = await mina2();
    await history(done, [{ ago: 2, complete: true }]);
    await app.get(NightlyClose).closeThrough(addDays(today, -1));
    for (const [item, v] of Object.entries(CORE)) await mark(done, item, v);
    await app.get(TreeReminder).remind(at(today, 20));
    await drain();
    expect(await kinds(done)).not.toContain('tree_reminder');
  });

  it('the tree reminder is for the tree on its last day: a watered tree that drank yesterday is not reminded', async () => {
    const p = await mina();
    await history(p, [
      { ago: 2, complete: true },
      { ago: 1, complete: true },
    ]);
    await app.get(NightlyClose).closeThrough(addDays(today, -1));
    const tree = await http(app)
      .get(`/v1/profiles/${p.profileId}/progress`)
      .set('Authorization', p.bearer)
      .expect(200);
    expect(tree.body.tree.thirst.state).toBe('watered');
    await app.get(TreeReminder).remind(at(today, 20));
    await drain();
    expect(await kinds(p)).not.toContain('tree_reminder');
  });

  it('the fasting reminders follow the Coptic calendar of 2027 at 07:00', async () => {
    const p = await mina();
    const fastOn = async (day: string, hour = 7) => {
      await app.get(FastReminders).remind(at(day, hour));
      await drain();
      return (await inbox(p)).items
        .filter((i) => i.kind === 'fast_reminder' && i.data.day === day)
        .map((i) => ({ ...i.data, body: i.body }));
    };
    // Easter 2027 is 2 May: Great Lent from 8 March, Jonah's fast 22-24 February.
    expect(await fastOn('2027-02-21')).toEqual([
      { day: '2027-02-21', fast: 'Jonah', body: 'مينا، بكرة يبدأ صوم يونان، ربنا يبارك صومك' },
    ]);
    expect(await fastOn('2027-02-24')).toEqual([]); // inside Jonah's fast
    expect(await fastOn('2027-03-07')).toEqual([expect.objectContaining({ fast: 'Lent' })]);
    // A Sunday of Lent is not a station: E3traf names Palm Sunday, Covenant Thursday, Easter.
    expect(await fastOn('2027-03-14')).toEqual([]);
    expect(await fastOn('2027-04-25')).toEqual([
      expect.objectContaining({ station: 'palmSunday' }),
    ]);
    expect(await fastOn('2027-04-29')).toEqual([
      expect.objectContaining({ station: 'covenantThursday' }),
    ]);
    expect(await fastOn('2027-04-30')).toEqual([]); // inside the Great Fast, not named by E3traf
    expect(await fastOn('2027-05-02')).toEqual([expect.objectContaining({ station: 'easter' })]);
    expect(await fastOn('2027-05-05')).toEqual([]); // the fifty days: no Wednesday fast
    expect(await fastOn('2027-06-20')).toEqual([expect.objectContaining({ fast: 'Apostles' })]);
    expect(await fastOn('2027-06-23')).toEqual([]); // inside the apostles' fast
    expect(await fastOn('2027-07-14')).toEqual([
      { day: '2027-07-14', body: 'مينا، النهارده صوم، ربنا يقوّي صومك' },
    ]);
    expect(await fastOn('2027-07-15')).toEqual([]); // a Thursday
    expect(await fastOn('2027-08-06')).toEqual([
      expect.objectContaining({ fast: 'SaintMaryFast' }),
    ]);
    expect(await fastOn('2027-11-24')).toEqual([expect.objectContaining({ fast: 'Christmas' })]);
    expect(await fastOn('2028-01-07')).toEqual([]); // Christmas on a Friday: no fast
    // The Epiphany paramoun of 2027 (Monday 18 January) is a season of one day: its eve.
    expect(await fastOn('2027-01-17')).toEqual([expect.objectContaining({ fast: 'Epiphany' })]);
    // Not at 08:00, and not when he turns them off.
    expect(await fastOn('2027-07-16', 8)).toEqual([]);
    await setPrefs(p, [{ kind: 'fast_reminder', enabled: false }]).expect(200);
    expect(await fastOn('2027-07-16')).toEqual([]);
  });

  it('a person nobody opens yet gets no reminders; when his mother links him his inbox holds only the link', async () => {
    // 5512 is in Church Admin and enrolled, but no account opens him yet.
    await app.get(ItemReminders).remind(at(today, 6));
    await app.get(FastReminders).remind(at('2027-07-14', 7));
    await drain();
    const p = await mina();
    expect(await kinds(p)).toEqual(['link']);
  });

  async function mina2() {
    await integrationPut(
      app,
      'people/5520',
      personBody({
        name: 'مارينا عادل فهيم',
        gender: 'female',
        birth_date: '2013-08-08',
        phones: { mother: ['01199887766'] },
        family_ref: 'fam-9',
        updated_at: AT,
      }),
    ).expect(200);
    const mother = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', mother.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مارينا عادل فهيم',
        birth_date: '2013-08-08',
        phone: '01199887766',
      })
      .expect(200);
    expect(res.body.outcome).toBe('linked');
    await drain();
    return { bearer: mother.bearer, profileId: res.body.profile_id as string };
  }
});
