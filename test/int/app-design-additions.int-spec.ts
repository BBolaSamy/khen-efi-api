import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate, nextNayrouz } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const COMPLETE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };

/**
 * The small additions the app's design needs (docs/app-design-gap.md, P1 to P6): days over a
 * range, the profile's facts with its class and servants, progress toward each medal, a
 * child's medals and days for the servant, and the class list's thirst and last communion.
 */
describe('what the app design needs from the API', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class8: string;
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
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) => integrationPut(app, path, body).expect(200);
    await put('cohorts/class-8', {
      name: 'فصل مار مرقس',
      kind: 'class',
      study_year: 8,
      updated_at: AT,
    });
    await put('people/5512', personBody({ study_year: 8 }));
    await put('people/900', personBody({ name: 'مينا سامح جرجس', family_ref: null, phones: {} }));
    const assign = (ref: string, body: object) =>
      put(`assignments/${ref}`, { updated_at: AT, ...body });
    await assign('m-5512', { kind: 'membership', person_ref: '5512', cohort_ref: 'class-8' });
    await assign('a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      permissions: ['view'],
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

  /** Mina joins from the class link: it continues Church Admin's person 5512. */
  async function mina() {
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
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
        gender: 'male',
        study_year: 8,
      })
      .expect(200);
    await app.get(OutboxWorker).drain(200);
    return { bearer: me.bearer, profileId: res.body.profile_id as string };
  }

  async function writeDays(
    profileId: string,
    days: { ago: number; marks: object; complete: boolean }[],
  ) {
    const { programVersionId } = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId } }),
    );
    await asSystem(owner, CHURCH_ID, (tx) =>
      tx.dayLog.createMany({
        data: days.map((d) => ({
          tenantId: CHURCH_ID,
          profileId,
          day: dayToDate(addDays(today, -d.ago)),
          programVersionId,
          marks: d.marks,
          complete: d.complete,
        })),
      }),
    );
  }

  it('P1: every day of a range, complete, marked or neither, for the owner and the servant', async () => {
    const m = await mina();
    await writeDays(m.profileId, [
      { ago: 2, marks: COMPLETE, complete: true },
      { ago: 1, marks: { prayer_prime: 1 }, complete: false },
    ]);
    const from = addDays(today, -3);
    const res = await http(app)
      .get(`/v1/profiles/${m.profileId}/days?from=${from}&to=${today}`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(res.body.items).toEqual([
      { day: from, complete: false, marked: false },
      { day: addDays(today, -2), complete: true, marked: true },
      { day: addDays(today, -1), complete: false, marked: true },
      { day: today, complete: false, marked: false },
    ]);

    const followed = await http(app)
      .get(`/v1/people/5512/days?from=${from}&to=${today}`)
      .set('Authorization', servant)
      .expect(200);
    expect(followed.body.items).toEqual(res.body.items);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.accessLog.findFirstOrThrow({ where: { profileId: m.profileId, what: 'days' } }),
      ),
    ).resolves.toMatchObject({ detail: `${from}..${today}` });
  });

  it('P1: refuses a reversed range, more than 93 days, or a bad day', async () => {
    const m = await mina();
    const get = (q: string) =>
      http(app).get(`/v1/profiles/${m.profileId}/days?${q}`).set('Authorization', m.bearer);
    const reversed = await get(`from=${today}&to=${addDays(today, -1)}`).expect(422);
    expect(reversed.body.error.details.fields[0].field).toBe('to');
    await get(`from=${addDays(today, -93)}&to=${today}`).expect(422);
    await get(`from=${addDays(today, -92)}&to=${today}`).expect(200);
    const bad = await get('from=yesterday&to=2026-11-27').expect(422);
    expect(bad.body.error.details.fields[0].field).toBe('from');
  });

  it('P2 and P3: the account screen: facts, class, servant, church, moving up at Nayrouz', async () => {
    const m = await mina();
    const res = await http(app)
      .get(`/v1/profiles/${m.profileId}/about`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(res.body).toEqual({
      display_name: 'مينا عادل فهيم',
      gender: 'male',
      study_year: 8,
      next_study_year: 9,
      moves_up_on: nextNayrouz(today),
      church: expect.any(String),
      classes: [{ id: class8, name: 'فصل مار مرقس' }],
      servants: ['مينا سامح جرجس'],
      // Set by the person (S-087): nothing yet.
      deacon: null,
      married: null,
      marriage_date: null,
      photo_url: null,
      photo_updated_at: null,
    });
  });

  it("P4: each locked medal says how far the profile is; P5: the servant sees the child's medals", async () => {
    const m = await mina();
    const own = await http(app)
      .get(`/v1/profiles/${m.profileId}/medals`)
      .set('Authorization', m.bearer)
      .expect(200);
    const complete10 = (own.body.locked as { key: string; progress: unknown }[]).find(
      (x) => x.key === 'complete_10',
    );
    expect(complete10?.progress).toEqual({ value: 0, goal: 10 });

    const followed = await http(app)
      .get('/v1/people/5512/medals')
      .set('Authorization', servant)
      .expect(200);
    expect(followed.body).toEqual(own.body);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.accessLog.count({ where: { profileId: m.profileId, what: 'medals' } }),
      ),
    ).resolves.toBe(1);
  });

  it("P6: the class list carries each member's tree thirst and last communion", async () => {
    await mina();
    await integrationPut(app, 'people/5512/sacraments', {
      sacraments: [{ kind: 'communion', date: addDays(today, -35) }],
    }).expect(200);
    const res = await http(app)
      .get(`/v1/cohorts/${class8}/summary`)
      .set('Authorization', servant)
      .expect(200);
    const member = (res.body.items as { person_ref: string }[]).find(
      (i) => i.person_ref === '5512',
    );
    expect(member).toMatchObject({
      tree_thirst_state: 'none',
      last_communion: addDays(today, -35),
    });
  });
});
