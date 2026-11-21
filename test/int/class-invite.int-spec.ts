import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { CLASS_INVITE } from '../../src/modules/identity';
import { SignedTokens } from '../../src/platform/auth/signed-token';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };

describe('S-035 class invite link', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class4a: string;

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
    for (const [ref, year] of [
      ['class-4a', 4],
      ['class-5b', 5],
    ] as const) {
      await put(`cohorts/${ref}`, { name: ref, kind: 'class', study_year: year, updated_at: AT });
    }
    // Two people who look alike to a plain join: same name, birth date and father's phone.
    await put('people/5512', personBody());
    await put('people/5599', personBody({ family_ref: 'fam-9' }));
    for (const ref of ['900', '901']) {
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }),
      );
    }
    const assign = (ref: string, body: object) =>
      put(`assignments/${ref}`, { updated_at: AT, ...body });
    await assign('m-5512', { kind: 'membership', person_ref: '5512', cohort_ref: 'class-4a' });
    await assign('m-5599', { kind: 'membership', person_ref: '5599', cohort_ref: 'class-5b' });
    await assign('a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-4a',
      permissions: ['view'],
    });
    await assign('a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-5b',
      permissions: ['view'],
    });
    class4a = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-4a' } }),
      )
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const invite = (bearer: string, cohortId = class4a) =>
    http(app)
      .post(`/v1/cohorts/${cohortId}/invite`)
      .set('Authorization', bearer)
      .send({ op_id: randomUUID() });
  const join = async (entry: object, status = 200) => {
    const guardian = await signedInAccount(app, owner);
    return http(app)
      .post('/v1/profiles/join')
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), ...entry })
      .expect(status);
  };
  const mina4a = async () =>
    (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '5512' } }),
      )
    ).id;

  it('only a servant assigned to the cohort may create its invite', async () => {
    const servant = await servantSession(app, 'uid-900', '900');
    const res = await invite(servant).expect(200);
    expect(res.body).toEqual({ token: expect.any(String), expires_at: expect.any(String) });
    const other = await servantSession(app, 'uid-901', '901');
    await invite(other).expect(403);
  });

  it('limits candidates to the cohort: a look-alike in another class does not get in the way', async () => {
    const plain = await join(MINA);
    expect(plain.body.outcome).toBe('pending'); // two candidates, alike: the servant decides
    const { token } = (await invite(await servantSession(app, 'uid-900', '900')).expect(200))
      .body as {
      token: string;
    };
    const res = await join({ ...MINA, invite: token });
    expect(res.body).toMatchObject({ outcome: 'linked', profile_id: await mina4a() });
  });

  it('raises the tier by one step when the name matches', async () => {
    const { token } = (await invite(await servantSession(app, 'uid-900', '900')).expect(200))
      .body as {
      token: string;
    };
    // Name and birth date without the phone: medium on its own, high inside the class.
    const entry = { ...MINA, phone: '01299999999' };
    const res = await join({ ...entry, invite: token });
    expect(res.body.outcome).toBe('linked');
  });

  it('refuses an expired or altered token with 422', async () => {
    const tokens = app.get(SignedTokens);
    const expired = tokens.sign(
      CLASS_INVITE,
      { t: CHURCH_ID, c: class4a },
      new Date(Date.now() - 1000),
    );
    const res = await join({ ...MINA, invite: expired }, 422);
    expect(res.body.error.code).toBe('validation_failed');
    const good = tokens.sign(
      CLASS_INVITE,
      { t: CHURCH_ID, c: class4a },
      new Date(Date.now() + 60_000),
    );
    await join({ ...MINA, invite: `${good.slice(0, -3)}abc` }, 422);
    const otherPurpose = tokens.sign(
      'claim',
      { t: CHURCH_ID, c: class4a },
      new Date(Date.now() + 60_000),
    );
    await join({ ...MINA, invite: otherPurpose }, 422);
  });
});
