import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { FakeChurchAdmin } from './fake-church-admin';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const today = cairoToday();
const ago = (n: number) => addDays(today, -n);

describe('S-060 sacrament dates both ways', () => {
  const church = new FakeChurchAdmin();
  let app: INestApplication;
  let owner: PrismaClient;
  let guardian: { bearer: string };
  let mina: string;

  beforeAll(async () => {
    await church.start();
    process.env.CHURCH_ADMIN_EVENTS_URL = church.url;
    process.env.CHURCH_ADMIN_EVENTS_SECRET = 'sacrament-exchange-secret-0123456789abcdef';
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
      permissions: ['view'],
    });
    guardian = await signedInAccount(app, owner);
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
    ).body.profile_id;
    await deliverAll();
    church.received.length = 0;
  });

  afterAll(async () => {
    delete process.env.CHURCH_ADMIN_EVENTS_URL;
    delete process.env.CHURCH_ADMIN_EVENTS_SECRET;
    await app.close();
    await owner.$disconnect();
    await church.stop();
  });

  async function deliverAll() {
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
  }
  const fromChurchAdmin = (ref: string, sacraments: object[]) =>
    integrationPut(app, `people/${ref}/sacraments`, { sacraments });
  const recordInApp = (kind: string, date: string) =>
    http(app)
      .post(`/v1/profiles/${mina}/sacraments`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), kind, date })
      .expect(200);

  it('adds dates from Church Admin with their source; a repeat adds nothing', async () => {
    const dates = [
      { kind: 'confession', date: '2026-11-10' },
      { kind: 'communion', date: '2026-11-19' },
    ];
    expect((await fromChurchAdmin('5512', dates).expect(200)).body).toEqual({
      person_ref: '5512',
      added: 2,
      waiting: false,
    });
    expect((await fromChurchAdmin('5512', dates).expect(200)).body).toEqual({
      person_ref: '5512',
      added: 0,
      waiting: false,
    });
    const rows = await asSystem(owner, CHURCH_ID, (tx) => tx.sacramentEvent.findMany());
    expect(rows.map((r) => r.source)).toEqual(['church_admin', 'church_admin']);
    // A person not synced yet: kept until he arrives (S-087, was 404 person_not_synced).
    expect((await fromChurchAdmin('nobody', dates).expect(202)).body).toEqual({
      person_ref: 'nobody',
      added: 0,
      waiting: true,
    });
  });

  it("sends the owner's own dates to Church Admin, and never sends Church Admin's back", async () => {
    await fromChurchAdmin('5512', [{ kind: 'confession', date: ago(10) }]).expect(200);
    await recordInApp('communion', ago(1));
    await deliverAll();
    expect(church.envelopes()).toEqual([
      expect.objectContaining({
        type: 'sacrament.recorded',
        data: { person_ref: '5512', kind: 'communion', date: ago(1) },
      }),
    ]);
  });

  it('the summary shows the latest date from either source', async () => {
    await fromChurchAdmin('5512', [
      { kind: 'confession', date: ago(10) },
      { kind: 'communion', date: ago(1) },
    ]).expect(200);
    await recordInApp('confession', today);
    await recordInApp('communion', ago(3));
    const servant = await servantSession(app, 'uid-900', '900');
    const summary = await http(app)
      .get('/v1/people/5512/summary')
      .set('Authorization', servant)
      .expect(200);
    expect(summary.body).toMatchObject({
      last_confession: today,
      last_communion: ago(1),
    });
  });
});
