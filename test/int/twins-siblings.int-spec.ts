import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const TWIN_PHONE = '01055556666';

describe('S-034 twins and sibling suggestions', () => {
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
    const person = (ref: string, over: Record<string, unknown>) =>
      integrationPut(app, `people/${ref}`, personBody(over)).expect(200);
    const twins = {
      birth_date: '2016-05-10',
      family_ref: 'fam-7',
      phones: { father: [TWIN_PHONE] },
    };
    await person('7001', { ...twins, name: 'ماركس عادل جرجس' });
    await person('7002', { ...twins, name: 'مارقص عادل جرجس' });
    const pair = {
      birth_date: '2017-02-02',
      family_ref: 'fam-8',
      phones: { mother: ['01077778888'] },
    };
    await person('8001', { ...pair, name: 'بيتر سامح نصيف' });
    await person('8002', { ...pair, name: 'مينا سامح نصيف' });
    await person('5512', {}); // مينا عادل فهيم, fam-1
    await person('5514', {
      name: 'مريم عادل فهيم',
      gender: 'female',
      birth_date: '2017-01-01',
      phones: {},
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const idOf = async (personRef: string) =>
    (
      await stored((tx) =>
        tx.profile.findUniqueOrThrow({
          where: { tenantId_personRef: { tenantId: CHURCH_ID, personRef } },
        }),
      )
    ).id;
  const join = (bearer: string, entry: object, opId = randomUUID()) =>
    http(app)
      .post('/v1/profiles/join')
      .set('Authorization', bearer)
      .send({ op_id: opId, ...entry })
      .expect(200);
  const twinEntry = (name: string) => ({ name, birth_date: '2016-05-10', phone: TWIN_PHONE });

  it('a first name close to both twins asks which one, with the two first names only', async () => {
    const me = await signedInAccount(app, owner);
    const opId = randomUUID();
    const res = await join(me.bearer, twinEntry('مارقس عادل جرجس'), opId);
    expect(res.body).toEqual({
      outcome: 'which_one',
      profile_id: null,
      request_id: null,
      choices: ['ماركس', 'مارقص'],
    });
    expect((await join(me.bearer, twinEntry('مارقس عادل جرجس'), opId)).body).toEqual(res.body);

    const answered = await join(me.bearer, { ...twinEntry('مارقس عادل جرجس'), choice: 'مارقص' });
    expect(answered.body).toMatchObject({ outcome: 'linked', profile_id: await idOf('7002') });
  });

  it('an exact first name links that twin; a near one fitting one twin links it, flagged twin', async () => {
    const a = await signedInAccount(app, owner);
    const exact = await join(a.bearer, twinEntry('ماركس عادل جرجس'));
    expect(exact.body).toMatchObject({ outcome: 'linked', profile_id: await idOf('7001') });

    const b = await signedInAccount(app, owner);
    const near = await join(b.bearer, {
      name: 'بيبر سامح نصيف', // one letter off "بيتر", far from "مينا"
      birth_date: '2017-02-02',
      phone: '01077778888',
    });
    expect(near.body).toMatchObject({ outcome: 'linked', profile_id: await idOf('8001') });
    await expect(
      stored((tx) => tx.linkRequest.findFirstOrThrow({ where: { accountId: b.accountId } })),
    ).resolves.toMatchObject({ twin: true, state: 'provisional' });
  });

  it('after a link, suggests unlinked siblings by first name; accepting one links him for review', async () => {
    const me = await signedInAccount(app, owner);
    await join(me.bearer, {
      name: 'مينا عادل فهيم',
      birth_date: '2015-03-14',
      phone: '01012345678',
    });
    const list = await http(app)
      .get('/v1/profiles/suggestions')
      .set('Authorization', me.bearer)
      .expect(200);
    expect(list.body).toEqual({
      items: [{ id: await idOf('5514'), first_name: 'مريم', sibling_of: await idOf('5512') }],
      next_cursor: null,
    });

    const mariam = await idOf('5514');
    const opId = randomUUID();
    const accept = () =>
      http(app)
        .post(`/v1/profiles/suggestions/${mariam}/accept`)
        .set('Authorization', me.bearer)
        .send({ op_id: opId })
        .expect(200);
    const res = await accept();
    expect(res.body).toMatchObject({ outcome: 'linked', profile_id: mariam });
    expect((await accept()).body).toEqual(res.body);
    await expect(
      stored((tx) => tx.linkRequest.findFirstOrThrow({ where: { profileId: mariam } })),
    ).resolves.toMatchObject({ source: 'sibling', state: 'provisional' });

    const after = await http(app)
      .get('/v1/profiles/suggestions')
      .set('Authorization', me.bearer)
      .expect(200);
    expect(after.body.items).toEqual([]);
  });

  it('when one twin is linked, the other is offered as a sibling', async () => {
    const me = await signedInAccount(app, owner);
    await join(me.bearer, twinEntry('ماركس عادل جرجس'));
    const list = await http(app)
      .get('/v1/profiles/suggestions')
      .set('Authorization', me.bearer)
      .expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: await idOf('7002'), first_name: 'مارقص' }),
    ]);
  });

  describe('a self link brings no suggestions (owner, 3 December 2026)', () => {
    // A prep-2 teen who may join with his own account, and his younger sister, not linked.
    const KYRILLOS = { name: 'كيرلس نبيل سمعان', birth_date: '2012-04-04', phone: '01066667777' };
    beforeEach(async () => {
      const family = { family_ref: 'fam-9', phones: { father: [KYRILLOS.phone] } };
      await integrationPut(
        app,
        'people/9001',
        personBody({
          ...family,
          name: KYRILLOS.name,
          birth_date: KYRILLOS.birth_date,
          study_year: 8,
        }),
      ).expect(200);
      await integrationPut(
        app,
        'people/9002',
        personBody({
          ...family,
          name: 'ماريا نبيل سمعان',
          gender: 'female',
          birth_date: '2019-08-08',
          study_year: 1,
          phones: {},
        }),
      ).expect(200);
    });
    const suggestions = (bearer: string) =>
      http(app).get('/v1/profiles/suggestions').set('Authorization', bearer).expect(200);
    const accept = (bearer: string, id: string) =>
      http(app)
        .post(`/v1/profiles/suggestions/${id}/accept`)
        .set('Authorization', bearer)
        .send({ op_id: randomUUID() });

    it('an account linked only as self is offered nobody, and accepting is 404', async () => {
      const teen = await signedInAccount(app, owner);
      const self = await join(teen.bearer, { ...KYRILLOS, role: 'self' });
      expect(self.body).toMatchObject({ outcome: 'linked', profile_id: await idOf('9001') });

      expect((await suggestions(teen.bearer)).body).toEqual({ items: [], next_cursor: null });
      const res = await accept(teen.bearer, await idOf('9002')).expect(404);
      expect(res.body.error.code).toBe('not_found');
      const profiles = await http(app)
        .get('/v1/profiles')
        .set('Authorization', teen.bearer)
        .expect(200);
      expect(profiles.body.items).toEqual([
        expect.objectContaining({ id: await idOf('9001'), role: 'self' }),
      ]);
    });

    it('guardian of one child and self of another: only the child’s siblings', async () => {
      const me = await signedInAccount(app, owner);
      await join(me.bearer, {
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
      });
      await join(me.bearer, { ...KYRILLOS, role: 'self' });

      expect((await suggestions(me.bearer)).body.items).toEqual([
        { id: await idOf('5514'), first_name: 'مريم', sibling_of: await idOf('5512') },
      ]);
      await accept(me.bearer, await idOf('9002')).expect(404);
      const res = await accept(me.bearer, await idOf('5514')).expect(200);
      expect(res.body).toMatchObject({ outcome: 'linked', profile_id: await idOf('5514') });
    });
  });

  it('an id that is not a suggestion for this account is 404', async () => {
    const me = await signedInAccount(app, owner);
    await join(me.bearer, {
      name: 'مينا عادل فهيم',
      birth_date: '2015-03-14',
      phone: '01012345678',
    });
    await http(app)
      .post(`/v1/profiles/suggestions/${await idOf('8001')}/accept`)
      .set('Authorization', me.bearer)
      .send({ op_id: randomUUID() })
      .expect(404);
  });
});
