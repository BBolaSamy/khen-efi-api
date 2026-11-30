import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday, nextNayrouz } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { integrationPut, personBody, servantSession } from './integration';

const CORE = { prayer_prime: 1, prayer_compline: 1, bible: 2 };
const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view';

/**
 * QA, the makhdoum app a year on: Church Admin moves him up at the Nayrouz, his own phone
 * joins his mother's account on his profile, a parent leaves the profile, and the account
 * screen names his own servants.
 */
describe('QA makhdoum app: a year on', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let stamp = 0;
  /** Each sync is newer than the one before. */
  const at = () => new Date(Date.UTC(2026, 10, 21, 9, 0, stamp++)).toISOString();
  const put = (path: string, body: object) =>
    integrationPut(app, path, { ...body, updated_at: at() }).expect(200);

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    await put('cohorts/svc-p', { name: 'خدمة الإعدادي والثانوي', kind: 'service' });
    await put('cohorts/class-9', {
      name: 'تالتة إعدادي',
      kind: 'class',
      study_year: 9,
      parent_ref: 'svc-p',
    });
    await put('cohorts/class-10', {
      name: 'أولى ثانوي',
      kind: 'class',
      study_year: 10,
      parent_ref: 'svc-p',
    });
    await put('people/5512', personBody({ study_year: 9 }));
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-9',
    });
    await put('people/900', personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }));
    await put('people/902', personBody({ name: 'ماري نبيل عزيز', family_ref: null, phones: {} }));
    // Class 9 has a boys' servant and a girls' servant.
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-9',
      permissions: ['view', 'set_rule'],
      scope: { gender: 'male' },
    });
    await put('assignments/a-902', {
      kind: 'servant',
      person_ref: '902',
      cohort_ref: 'class-9',
      permissions: ['view'],
      scope: { gender: 'female' },
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const drain = () => app.get(OutboxWorker).drain(1000);
  const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };

  async function linkMina() {
    const mother = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', mother.bearer)
      .send({ op_id: randomUUID(), ...MINA })
      .expect(200);
    expect(res.body.outcome).toBe('linked');
    await drain();
    return { ...mother, profileId: res.body.profile_id as string };
  }

  it("«خادمك»: the account screen names the servants who serve him, not the girls' servant of his class", async () => {
    const m = await linkMina();
    const about = await http(app)
      .get(`/v1/profiles/${m.profileId}/about`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(about.body.classes.map((c: { name: string }) => c.name)).toEqual(['تالتة إعدادي']);
    expect(about.body.servants).toEqual(['بيشوي سمير حنا']);
  });

  it('the Nayrouz: Church Admin moves him to first secondary; his skin, account screen, shelf and board follow, his progress stays', async () => {
    const m = await linkMina();
    for (const [item, v] of Object.entries(CORE)) {
      await http(app)
        .post(`/v1/profiles/${m.profileId}/days/${today}/marks`)
        .set('Authorization', m.bearer)
        .send({ op_id: randomUUID(), item, value: v })
        .expect(200);
    }
    await put('people/950', personBody({ name: 'أبونا بيشوي', family_ref: null, phones: {} }));
    await put('assignments/a-950', { kind: 'priest', person_ref: '950' });
    const priest = await servantSession(app, 'uid-950', '950');
    await http(app)
      .post('/v1/library/books')
      .set('Authorization', priest)
      .send({ op_id: randomUUID(), title: 'كتاب الثانوي', drive_url: DRIVE, stages: ['secondary'] })
      .expect(200);
    const before = await http(app)
      .get(`/v1/profiles/${m.profileId}/progress`)
      .set('Authorization', m.bearer)
      .expect(200);
    const shelfBefore = await http(app)
      .get(`/v1/profiles/${m.profileId}/library`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(shelfBefore.body.items).toEqual([]);

    // Church Admin rolls the year: the new study year and the new class.
    await put('people/5512', personBody({ study_year: 10 }));
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-10',
    });
    await drain();

    const picker = await http(app).get('/v1/profiles').set('Authorization', m.bearer).expect(200);
    expect(picker.body.items[0]).toMatchObject({ id: m.profileId, stage: 'secondary' });
    const after = await http(app)
      .get(`/v1/profiles/${m.profileId}/progress`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(after.body).toEqual(before.body);
    const about = await http(app)
      .get(`/v1/profiles/${m.profileId}/about`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(about.body).toMatchObject({
      study_year: 10,
      next_study_year: 11,
      moves_up_on: nextNayrouz(today),
      classes: [expect.objectContaining({ name: 'أولى ثانوي' })],
    });
    const shelf = await http(app)
      .get(`/v1/profiles/${m.profileId}/library`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(shelf.body.items.map((b: { title: string }) => b.title)).toEqual(['كتاب الثانوي']);
    const board = await http(app)
      .get(`/v1/profiles/${m.profileId}/leaderboard`)
      .set('Authorization', m.bearer)
      .expect(200);
    expect(board.body).toMatchObject({ study_year: 10, me: { rank: 1, points: 5, of: 1 } });
  });

  it('his own phone: a second account reaches his profile after his servant approves; a parent may leave, the last one may not', async () => {
    const m = await linkMina();
    await http(app)
      .post(`/v1/profiles/${m.profileId}/days/${today}/marks`)
      .set('Authorization', m.bearer)
      .send({ op_id: randomUUID(), item: 'prayer_prime', value: 1 })
      .expect(200);
    const servant = await servantSession(app, 'uid-900', '900');

    // Mina, now 11, signs in on his own phone and links himself.
    const own = await signedInAccount(app, owner);
    const asked = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', own.bearer)
      .send({ op_id: randomUUID(), ...MINA })
      .expect(200);
    // His profile already has a link and data: it waits for the servant.
    expect(asked.body).toMatchObject({ outcome: 'pending', profile_id: null });
    expect(
      (await http(app).get('/v1/profiles').set('Authorization', own.bearer).expect(200)).body.items,
    ).toEqual([]);
    await http(app)
      .post(`/v1/link-requests/${asked.body.request_id}/approve`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    const picker = await http(app).get('/v1/profiles').set('Authorization', own.bearer).expect(200);
    expect(picker.body.items).toEqual([expect.objectContaining({ id: m.profileId })]);
    // All his history is there.
    const day = await http(app)
      .get(`/v1/profiles/${m.profileId}/days/${today}`)
      .set('Authorization', own.bearer)
      .expect(200);
    expect(day.body.items.find((i: { key: string }) => i.key === 'prayer_prime').value).toBe(1);

    // His mother leaves the profile; he cannot leave it with no one.
    await http(app)
      .delete(`/v1/profiles/${m.profileId}/links/${m.accountId}`)
      .set('Authorization', m.bearer)
      .expect(204);
    await http(app)
      .get(`/v1/profiles/${m.profileId}/days/${today}`)
      .set('Authorization', m.bearer)
      .expect(403);
    await http(app)
      .delete(`/v1/profiles/${m.profileId}/links/${own.accountId}`)
      .set('Authorization', own.bearer)
      .expect(409);
  });
});
