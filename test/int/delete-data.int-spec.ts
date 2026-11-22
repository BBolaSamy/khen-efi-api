import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };

describe("S-075 deleting a profile's data", () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let guardian: { bearer: string };
  let servant: string;
  let mina: string;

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
    await put('cohorts/class-4a', { name: 'رابعة', kind: 'class', study_year: 4 });
    await put('people/5512', personBody());
    await put(
      'people/900',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
    );
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view', 'set_rule'],
    });
    guardian = await signedInAccount(app, owner);
    mina = (
      await http(app)
        .post('/v1/profiles/join')
        .set('Authorization', guardian.bearer)
        .send({ op_id: randomUUID(), ...MINA })
        .expect(200)
    ).body.profile_id;
    const g = (path: string, body: object) =>
      http(app)
        .post(`/v1/profiles/${mina}/${path}`)
        .set('Authorization', guardian.bearer)
        .send({ op_id: randomUUID(), ...body })
        .expect(200);
    for (const [item, value] of Object.entries({ prayer_prime: 1, prayer_compline: 1, bible: 2 })) {
      await g(`days/${today}/marks`, { item, value });
    }
    await g('sacraments', { kind: 'communion', date: addDays(today, -1) });
    await http(app)
      .put(`/v1/profiles/${mina}/notification-prefs`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), items: [{ kind: 'medal', enabled: false }] })
      .expect(200);
    servant = await servantSession(app, 'uid-900', '900');
    await http(app)
      .put('/v1/people/5512/rule')
      .set('Authorization', servant)
      .send({
        op_id: randomUUID(),
        effective_date: addDays(today, 1),
        weekdays: Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          items: [{ key: 'bible', target: 3 }],
        })),
      })
      .expect(200);
    await stored((tx) =>
      tx.medalAward.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: mina,
          medalKey: 'streak_7',
          awardedOn: dayToDate(today),
        },
      }),
    );
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
    await http(app).get('/v1/people/5512/summary').set('Authorization', servant).expect(200);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const remove = (bearer: string, confirm: string) =>
    http(app)
      .delete(`/v1/profiles/${mina}/data`)
      .set('Authorization', bearer)
      .send({ op_id: randomUUID(), confirm });
  const counts = () =>
    stored(async (tx) => {
      const where = { profileId: mina };
      return {
        days: await tx.dayLog.count({ where }),
        marks: await tx.markEvent.count({ where }),
        rules: await tx.ruleVersion.count({ where }),
        progress: await tx.progress.count({ where }),
        medals: await tx.medalAward.count({ where }),
        sacraments: await tx.sacramentEvent.count({ where }),
        inbox: await tx.inboxItem.count({ where }),
        prefs: await tx.notificationPref.count({ where }),
        summaries: await tx.dailySummary.count({ where }),
        links: await tx.accountProfile.count({ where }),
      };
    });

  it("removes the profile's data, lists what was removed, and keeps the person and access_log", async () => {
    const accessBefore = await stored((tx) => tx.accessLog.count({ where: { profileId: mina } }));
    expect(accessBefore).toBeGreaterThan(0);
    const res = await remove(guardian.bearer, 'مينا').expect(200);
    expect(res.body.removed).toMatchObject({
      days: 1,
      marks: 3,
      rule_versions: 1,
      progress: 1,
      medals: 1,
      sacraments: 1,
      notification_prefs: 1,
      links: 1,
    });
    expect(res.body.removed.inbox).toBeGreaterThan(0);
    expect(res.body.removed.daily_summaries).toBeGreaterThan(0);
    expect(Object.values(await counts()).every((n) => n === 0)).toBe(true);
    const person = await stored((tx) => tx.profile.findUniqueOrThrow({ where: { id: mina } }));
    expect(person).toMatchObject({ personRef: '5512', state: 'active', pinHash: null });
    await expect(stored((tx) => tx.accessLog.count({ where: { profileId: mina } }))).resolves.toBe(
      accessBefore,
    );
    const picker = await http(app)
      .get('/v1/profiles')
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(picker.body.items).toEqual([]);
    // Empty again: a new join links at once.
    const again = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...MINA })
      .expect(200);
    expect(again.body.outcome).toBe('linked');
  });

  it('needs the typed confirmation', async () => {
    await remove(guardian.bearer, 'مارك').expect(422);
    expect((await counts()).days).toBe(1);
  });

  it('a follower may not', async () => {
    await remove(servant, 'مينا').expect(403);
    expect((await counts()).days).toBe(1);
  });
});
