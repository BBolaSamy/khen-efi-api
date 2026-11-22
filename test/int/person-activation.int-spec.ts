import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { FakeChurchAdmin } from './fake-church-admin';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };

/*
 * Design section 5: integration listens to profile.linked and sends it to Church Admin;
 * section 12, Part A step 6: coreEvents marks the person "activated" when linked.
 */
describe('profile.linked reaches Church Admin', () => {
  const church = new FakeChurchAdmin();
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    await church.start();
    process.env.CHURCH_ADMIN_EVENTS_URL = church.url;
    process.env.CHURCH_ADMIN_EVENTS_SECRET = 'person-activation-secret-0123456789abcdef';
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
    church.received.length = 0;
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
  const types = () => church.envelopes().map((e) => [e.type, e.data]);
  const join = async () => {
    const guardian = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...MINA })
      .expect(200);
    return res.body as { outcome: string; request_id: string };
  };

  it('sends person.linked with the person_ref only when a guardian links the child', async () => {
    const linked = await join();
    expect(linked.outcome).toBe('linked');
    await deliverAll();
    expect(types()).toContainEqual(['person.linked', { person_ref: '5512' }]);
  });

  it('sends person.unlinked when the servant rejects the only link', async () => {
    const linked = await join();
    await deliverAll();
    church.received.length = 0;
    const servant = await servantSession(app, 'uid-900', '900');
    await http(app)
      .post(`/v1/link-requests/${linked.request_id}/reject`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    await deliverAll();
    expect(types()).toContainEqual(['person.unlinked', { person_ref: '5512' }]);
    expect(types().map(([t]) => t)).not.toContain('person.linked');
  });
});
