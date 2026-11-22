import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const MINA = { name: 'مينا عادل فهيم', birth_date: '2015-03-14', phone: '01012345678' };

describe('S-032 link a child by matching', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    app.get(RateLimiter).reset();
    await integrationPut(app, 'people/5512', personBody()).expect(200);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const minaId = async () =>
    (
      await stored((tx) =>
        tx.profile.findUniqueOrThrow({
          where: { tenantId_personRef: { tenantId: CHURCH_ID, personRef: '5512' } },
        }),
      )
    ).id;
  const join = (bearer: string, entry: object = MINA, opId = randomUUID()) =>
    http(app)
      .post('/v1/profiles/join')
      .set('Authorization', bearer)
      .send({ op_id: opId, ...entry });

  it('high: links the account at once as guardian, provisionally, and emits profile.linked', async () => {
    const me = await signedInAccount(app, owner);
    const res = await join(me.bearer).expect(200);
    expect(res.body).toEqual({
      outcome: 'linked',
      profile_id: await minaId(),
      request_id: expect.any(String),
      choices: null,
    });
    const profiles = await http(app)
      .get('/v1/profiles')
      .set('Authorization', me.bearer)
      .expect(200);
    expect(profiles.body.items).toEqual([
      expect.objectContaining({ id: await minaId(), role: 'guardian', stage: 'primary' }),
    ]);
    await expect(stored((tx) => tx.linkRequest.findFirstOrThrow())).resolves.toMatchObject({
      state: 'provisional',
      tier: 'high',
      linkedAt: expect.any(Date),
    });
    const event = await owner.outbox.findFirstOrThrow({ where: { type: 'profile.linked' } });
    expect(event.payload).toEqual({
      profile_id: await minaId(),
      person_ref: '5512',
      account_id: me.accountId,
    });
  });

  it('medium: a pending request, and no link', async () => {
    const me = await signedInAccount(app, owner);
    const res = await join(me.bearer, { ...MINA, phone: '01299999999' }).expect(200);
    expect(res.body).toEqual({
      outcome: 'pending',
      profile_id: null,
      request_id: expect.any(String),
      choices: null,
    });
    await expect(stored((tx) => tx.accountProfile.count())).resolves.toBe(0);
    await expect(stored((tx) => tx.linkRequest.findFirstOrThrow())).resolves.toMatchObject({
      state: 'pending',
      tier: 'medium',
      profileId: await minaId(),
    });
    await expect(owner.outbox.count({ where: { type: 'profile.linked' } })).resolves.toBe(0);
  });

  it('weak: not found', async () => {
    const me = await signedInAccount(app, owner);
    const res = await join(me.bearer, {
      name: 'كيرلس نبيل سمعان',
      birth_date: '2014-01-01',
      phone: '01299999999',
    }).expect(200);
    expect(res.body).toEqual({
      outcome: 'not_found',
      profile_id: null,
      request_id: null,
      choices: null,
    });
  });

  it('never answers with a name or anything that was not typed', async () => {
    await integrationPut(
      app,
      'people/5513',
      personBody({ name: 'مينا عادل جرجس', updated_at: '2026-11-21T09:00:00Z' }),
    ).expect(200);
    const me = await signedInAccount(app, owner);
    for (const entry of [MINA, { ...MINA, name: 'مينا عادل' }, { ...MINA, phone: '01299999999' }]) {
      const res = await join(me.bearer, entry).expect(200);
      expect(Object.keys(res.body).sort()).toEqual([
        'choices',
        'outcome',
        'profile_id',
        'request_id',
      ]);
      const text = JSON.stringify(res.body);
      for (const word of ['فهيم', 'جرجس', '5512', '5513', '2015']) expect(text).not.toContain(word);
    }
  });

  it('the same op_id returns the first answer and changes nothing', async () => {
    const me = await signedInAccount(app, owner);
    const opId = randomUUID();
    const first = await join(me.bearer, MINA, opId).expect(200);
    const again = await join(me.bearer, MINA, opId).expect(200);
    expect(again.body).toEqual(first.body);
    await expect(stored((tx) => tx.linkRequest.count())).resolves.toBe(1);
  });

  it('a profile with spiritual data is never linked at once: it becomes a pending request', async () => {
    const id = await minaId();
    await stored(async (tx) => {
      const { programVersionId } = await tx.enrollment.findFirstOrThrow({
        where: { profileId: id },
      });
      await tx.dayLog.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: id,
          day: dayToDate('2026-11-20'),
          programVersionId,
          marks: { bible: 1 },
          complete: false,
        },
      });
    });
    const me = await signedInAccount(app, owner);
    const res = await join(me.bearer).expect(200);
    expect(res.body.outcome).toBe('pending');
    await expect(stored((tx) => tx.accountProfile.count())).resolves.toBe(0);
  });

  it('limits attempts per account per day', async () => {
    const me = await signedInAccount(app, owner);
    const wrong = {
      ...MINA,
      name: 'كيرلس نبيل سمعان',
      phone: '01299999999',
      birth_date: '2010-01-01',
    };
    for (let i = 0; i < 5; i++) await join(me.bearer, wrong).expect(200);
    const res = await join(me.bearer, MINA).expect(429);
    expect(res.body.error.code).toBe('rate_limited');
    // Another account is not affected.
    const other = await signedInAccount(app, owner);
    await join(other.bearer).expect(200);
  });

  it('refuses a name that is not Arabic and a phone that is not a mobile', async () => {
    const me = await signedInAccount(app, owner);
    await join(me.bearer, { ...MINA, name: 'Mina Adel Fahim' }).expect(422);
    await join(me.bearer, { ...MINA, phone: '0223456789' }).expect(422);
  });

  it('needs a makhdoum-app session', async () => {
    await http(app)
      .post('/v1/profiles/join')
      .send({ op_id: randomUUID(), ...MINA })
      .expect(401);
  });
});
