import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';
const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };

describe('S-073 church settings', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let admin: string;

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
    await put('people/5512', personBody()); // study year 4
    await put(
      'people/800',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
    );
    await put('users/uid-800', { person_ref: '800', state: 'approved', admin: true });
    const res = await http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: await signedIn(CHURCH_ADMIN_PROJECT, 'uid-800'), client_app: 'core-admin' })
      .expect(200);
    admin = `Bearer ${res.body.access_token as string}`;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const setting = '/v1/admin/settings/min_independent_study_year';
  const join = async (role?: string) => {
    const me = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', me.bearer)
      .send({ op_id: randomUUID(), ...MINA, ...(role && { role }) });
    return { me, res };
  };

  it('reads the default (sixth primary) and sets a valid value', async () => {
    expect((await http(app).get(setting).set('Authorization', admin).expect(200)).body).toEqual({
      key: 'min_independent_study_year',
      value: 6,
    });
    const set = await http(app)
      .put(setting)
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), value: 9 })
      .expect(200);
    expect(set.body).toEqual({ key: 'min_independent_study_year', value: 9 });
    await http(app)
      .put(setting)
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), value: 'six' })
      .expect(422);
    await http(app)
      .put(setting)
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), value: 40 })
      .expect(422);
    await http(app).get('/v1/admin/settings/no_such_key').set('Authorization', admin).expect(404);
  });

  it('only the dashboard with the admin permission', async () => {
    const guardian = await signedInAccount(app, owner);
    await http(app).get(setting).set('Authorization', guardian.bearer).expect(403);
  });

  it('the join: below the minimum a child is linked only through a guardian', async () => {
    const young = await join('self');
    expect(young.res.status).toBe(422);
    expect(young.res.body.error.details.fields[0].field).toBe('role');
    expect((await join()).res.body.outcome).toBe('linked'); // as guardian: fine
  });

  it('from the minimum on, the child may link his own account', async () => {
    await http(app)
      .put(setting)
      .set('Authorization', admin)
      .send({ op_id: randomUUID(), value: 4 })
      .expect(200);
    const own = await join('self');
    expect(own.res.body.outcome).toBe('linked');
    const picker = await http(app)
      .get('/v1/profiles')
      .set('Authorization', own.me.bearer)
      .expect(200);
    expect(picker.body.items[0].role).toBe('self');
  });
});
