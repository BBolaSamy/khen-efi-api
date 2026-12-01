import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-12-01T09:00:00Z';

interface Person {
  profile_id: string;
  person_ref: string | null;
  name: string;
  stage: string | null;
  cohorts: string[];
  linked: boolean;
  accounts: number;
  created_at: string;
  linked_at: string | null;
  last_active_day: string | null;
}

describe('S-102 the dashboard users list', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let admin: string;
  let adminAccount: string;
  let mina: string;
  const today = cairoToday();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();

    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect((r) => {
        if (r.status >= 300) throw new Error(`${path}: ${r.status}`);
      });
    await put('cohorts/class-4a', { name: 'رابعة ابتدائي', kind: 'class', study_year: 4 });
    await put('people/5512', personBody());
    await put('people/5513', personBody({ name: 'مريم عادل فهيم', gender: 'female' }));
    await put(
      'people/800',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
    );
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    await put('assignments/m-5513', {
      kind: 'membership',
      person_ref: '5513',
      cohort_ref: 'class-4a',
    });
    await put('users/uid-800', { person_ref: '800', state: 'approved', admin: true });
    const res = await http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: await signedIn(CHURCH_ADMIN_PROJECT, 'uid-800'), client_app: 'core-admin' })
      .expect(200);
    admin = `Bearer ${res.body.access_token as string}`;
    adminAccount = res.body.account_id as string;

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
    await http(app)
      .post(`/v1/profiles/${mina}/days/${today}/marks`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(200);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const people = (query = '', bearer = admin) =>
    http(app).get(`/v1/admin/people${query}`).set('Authorization', bearer);
  const byName = (items: Person[], name: string) => items.find((p) => p.name === name)!;

  it("lists the church's people: name, stage, class, linked, last active day", async () => {
    const res = await people().expect(200);
    expect(res.body.total).toBe(3);
    const items = res.body.items as Person[];
    expect(byName(items, 'مينا عادل فهيم')).toEqual({
      profile_id: mina,
      person_ref: '5512',
      name: 'مينا عادل فهيم',
      stage: 'primary',
      cohorts: ['رابعة ابتدائي'],
      linked: true,
      accounts: 1,
      created_at: expect.any(String),
      linked_at: expect.any(String),
      last_active_day: today,
    });
    expect(byName(items, 'مريم عادل فهيم')).toMatchObject({
      linked: false,
      accounts: 0,
      linked_at: null,
      last_active_day: null,
    });
    expect(byName(items, 'بيشوي سمير حنا')).toMatchObject({ stage: 'servant', linked: true });
  });

  it('never returns birth dates, phones, notebook marks or writings', async () => {
    const res = await people().expect(200);
    const text = JSON.stringify(res.body);
    for (const leak of ['2015-03-14', '01012345678', '+201112345678', 'birth', 'phone', 'marks'])
      expect(text).not.toContain(leak);
  });

  it('writes access_log for every person shown, as the admin reading', async () => {
    const logs = () =>
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.accessLog.findMany({ where: { readerAccountId: adminAccount }, orderBy: { id: 'asc' } }),
      );
    const before = (await logs()).length;
    const res = await people('?linked=yes').expect(200);
    const shown = (res.body.items as Person[]).map((p) => p.profile_id);
    expect(shown.length).toBeGreaterThan(0);
    const added = (await logs()).slice(before);
    expect(added).toHaveLength(shown.length);
    expect(added.every((l) => l.what === 'admin_people')).toBe(true);
    expect(new Set(added.map((l) => l.profileId))).toEqual(new Set(shown));
  });

  it('filters by name, stage and linked', async () => {
    const named = await people(`?q=${encodeURIComponent('مريم')}`).expect(200);
    expect((named.body.items as Person[]).map((p) => p.name)).toEqual(['مريم عادل فهيم']);
    const servants = await people('?stage=servant').expect(200);
    expect((servants.body.items as Person[]).map((p) => p.name)).toEqual(['بيشوي سمير حنا']);
    const unlinked = await people('?linked=no').expect(200);
    expect(unlinked.body).toMatchObject({ total: 1 });
    await people('?linked=maybe').expect(422);
  });

  it('pages by cursor, by name, without repeats', async () => {
    const first = await people('?limit=2').expect(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.next_cursor).toEqual(expect.any(String));
    const second = await people(`?limit=2&cursor=${first.body.next_cursor as string}`).expect(200);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.next_cursor).toBeNull();
    const names = [...first.body.items, ...second.body.items].map((p: Person) => p.name);
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : 1)));
    expect(new Set(names).size).toBe(3);
    await people('?cursor=not-a-cursor').expect(422);
  });

  it('only for an admin', async () => {
    const guardian = await signedInAccount(app, owner);
    await people('', guardian.bearer).expect(403);
    const notAdmin = await signedInAccount(app, owner, 'core-admin');
    await people('', notAdmin.bearer).expect(403);
  });
});
