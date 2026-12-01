import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { systemAdminSession } from './system-admin';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-12-01T09:00:00Z';
const OTHER_CHURCH = '01937000-0000-7000-8000-0000000000f2';

describe('S-101 the dashboard numbers: aggregate counts for the admin church', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let admin: string;
  let mina: string;
  const today = cairoToday();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();

    await integrationPut(app, 'cohorts/cls-1', {
      name: 'رابعة ابتدائي',
      kind: 'class',
      updated_at: AT,
    }).expect(200);
    await integrationPut(app, 'people/5512', { ...personBody(), updated_at: AT }).expect(200);
    await integrationPut(app, 'people/800', {
      ...personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
      updated_at: AT,
    }).expect(200);
    await integrationPut(app, 'users/uid-800', {
      person_ref: '800',
      state: 'approved',
      admin: true,
      updated_at: AT,
    }).expect(200);
    admin = (await systemAdminSession(app)).bearer;

    // A guardian joins his child and marks twice today.
    const guardian = await signedInAccount(app, owner);
    mina = (
      await http(app)
        .post('/v1/profiles/join')
        .set('Authorization', guardian.bearer)
        .send({
          op_id: randomUUID(),
          name: 'مينا عادل فهيم',
          birth_date: '2015-03-14',
          phone: '01012345678',
        })
        .expect(200)
    ).body.profile_id as string;
    for (const item of ['bible', 'prayer_prime'])
      await http(app)
        .post(`/v1/profiles/${mina}/days/${today}/marks`)
        .set('Authorization', guardian.bearer)
        .send({ op_id: randomUUID(), item, value: 1 })
        .expect(200);

    // A complete day and a medal, written as the engine would.
    await asSystem(owner, CHURCH_ID, async (tx) => {
      await tx.dayLog.updateMany({ where: { profileId: mina }, data: { complete: true } });
      await tx.medalAward.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: mina,
          medalKey: 'streak_7',
          awardedOn: dayToDate(today),
        },
      });
    });

    // Another church: none of it is counted.
    await asSystem(owner, OTHER_CHURCH, async (tx) => {
      await tx.tenant.create({ data: { id: OTHER_CHURCH, name: 'كنيسة تانية' } });
      await tx.profile.create({
        data: { tenantId: OTHER_CHURCH, displayName: 'يوسف ناجي سليمان' },
      });
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  // Two churches on the server: the system admin names the one he looks at (S-106).
  const stats = (query = '', bearer = admin) =>
    http(app)
      .get(`/v1/admin/stats${query}${query ? '&' : '?'}church=${CHURCH_ID}`)
      .set('Authorization', bearer);

  it('counts the church: totals, active windows and stages', async () => {
    const res = await stats(`?from=${today}&to=${today}`).expect(200);
    expect(res.body).toMatchObject({
      from: today,
      to: today,
      today,
      totals: { accounts: 2, profiles: 2, linked_profiles: 2, cohorts: 1 },
      active_profiles: { day: 1, week: 1, month: 1 },
      // The servant 800 is synced but never signed in; the dashboard's admin is no church's.
      active_accounts: { day: 1, week: 1, month: 1 },
    });
    expect(res.body.profiles_per_stage).toEqual(
      expect.arrayContaining([
        { stage: 'primary', profiles: 1 },
        { stage: 'servant', profiles: 1 },
      ]),
    );
  });

  it('counts each day: sign-ins, accounts, profiles, marks, complete days, joins, requests, medals', async () => {
    const res = await stats(`?from=${today}&to=${today}`).expect(200);
    expect(res.body.days).toEqual([
      {
        day: today,
        active_profiles: 1,
        sign_ins: 1,
        new_accounts: 2,
        new_profiles: 2,
        marks: 2,
        complete_days: 1,
        joins: 2,
        link_requests: 1,
        medals: 1,
      },
    ]);
  });

  it('has a row for every day of the range, oldest first, zero when nothing happened', async () => {
    const from = addDays(today, -6);
    const res = await stats(`?from=${from}&to=${today}`).expect(200);
    const days = res.body.days as { day: string; marks: number }[];
    expect(days.map((d) => d.day)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(from, i)));
    expect(days.slice(0, 6).every((d) => d.marks === 0)).toBe(true);
  });

  it('defaults to the last 30 days', async () => {
    const res = await stats().expect(200);
    expect(res.body).toMatchObject({ from: addDays(today, -29), to: today });
    expect(res.body.days).toHaveLength(30);
  });

  it('returns counts only, never a person', async () => {
    const body = JSON.stringify((await stats().expect(200)).body);
    for (const leak of [mina, '5512', 'مينا', 'بيشوي', '01012345678'])
      expect(body).not.toContain(leak);
  });

  it('refuses a bad range', async () => {
    await stats(`?from=${today}&to=${addDays(today, -1)}`).expect(422);
    await stats(`?from=2026-02-30&to=${today}`).expect(422);
    await stats(`?from=${addDays(today, -366)}&to=${today}`).expect(422);
  });

  it('only for an admin', async () => {
    const guardian = await signedInAccount(app, owner);
    await stats('', guardian.bearer).expect(403);
    const notAdmin = await signedInAccount(app, owner, 'core-admin');
    await stats('', notAdmin.bearer).expect(403);
  });
});
