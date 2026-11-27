import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator } from './firebase-tokens';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody, servantSession } from './integration';

const AT = '2026-11-21T09:00:00Z';
/** A girl who is not in Church Admin, writing her own profile from the class link. */
const KATRINE = {
  name: 'كاترين فادي لطيف',
  birth_date: '2013-03-03',
  phone: '01223456789',
  gender: 'female',
  study_year: 8,
  mother_phone: '0100 987 6543',
};

/**
 * S-080 (owner, 27 November 2026): the person writes their own profile from the class link,
 * and it opens at once: the servant gave the link. It continues the person Church Admin holds
 * when that is safe, and otherwise opens a new profile in the class.
 */
describe('S-080 a profile written from the class link', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let class8: string;
  let servant: string;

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
      ['class-8', 8],
      ['class-9', 9],
    ] as const) {
      await put(`cohorts/${ref}`, { name: ref, kind: 'class', study_year: year, updated_at: AT });
    }
    await put('people/5512', personBody({ study_year: 8 }));
    for (const ref of ['900', '901']) {
      await put(
        `people/${ref}`,
        personBody({ name: 'بيشوي سمير حنا', family_ref: null, phones: {} }),
      );
    }
    const assign = (ref: string, body: object) =>
      put(`assignments/${ref}`, { updated_at: AT, ...body });
    await assign('m-5512', { kind: 'membership', person_ref: '5512', cohort_ref: 'class-8' });
    await assign('a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'class-8',
      permissions: ['view'],
    });
    await assign('a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-9',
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

  async function inviteToken(): Promise<string> {
    const res = await http(app)
      .post(`/v1/cohorts/${class8}/invite`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    return res.body.token as string;
  }

  async function writeProfile(entry: object = KATRINE) {
    const person = await signedInAccount(app, owner);
    const res = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', person.bearer)
      .send({ op_id: randomUUID(), invite: await inviteToken(), ...entry })
      .expect(200);
    return { person, res };
  }

  const requests = () =>
    http(app).get(`/v1/cohorts/${class8}/link-requests`).set('Authorization', servant).expect(200);
  const classRefs = async () => {
    await app.get(OutboxWorker).drain(200);
    const res = await http(app)
      .get(`/v1/cohorts/${class8}/summary`)
      .set('Authorization', servant)
      .expect(200);
    return (res.body.items as { person_ref: string }[]).map((m) => m.person_ref);
  };
  const mine = (bearer: string) =>
    http(app).get('/v1/profiles/join-requests').set('Authorization', bearer).expect(200);
  const profilesOf = (bearer: string) =>
    http(app).get('/v1/profiles').set('Authorization', bearer).expect(200);

  it('opens at once as a new profile in the class: no one waits for the servant', async () => {
    const { person, res } = await writeProfile();
    const profiles = await profilesOf(person.bearer);
    expect(profiles.body.items).toEqual([
      expect.objectContaining({ display_name: KATRINE.name, stage: 'prep', role: 'self' }),
    ]);
    expect(res.body).toMatchObject({ outcome: 'linked', profile_id: profiles.body.items[0].id });
    expect((await mine(person.bearer)).body.items).toEqual([
      expect.objectContaining({
        state: 'approved',
        source: 'written',
        name: KATRINE.name,
        profile_id: profiles.body.items[0].id,
      }),
    ]);
    // Nothing left for the servant to decide.
    expect((await requests()).body.items).toEqual([]);

    const held = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findUniqueOrThrow({ where: { id: profiles.body.items[0].id as string } }),
    );
    expect(held.personRef).toMatch(/^core:/);
    expect(await classRefs()).toContain(held.personRef);

    // The servant may reach her (owner: optional data).
    const card = await http(app)
      .get(`/v1/people/${held.personRef}/summary`)
      .set('Authorization', servant)
      .expect(200);
    expect(card.body.contact).toEqual({
      birth_date: KATRINE.birth_date,
      phone: '+201223456789',
      father_phone: null,
      mother_phone: '+201009876543',
    });
  });

  const MINA = {
    ...KATRINE,
    name: 'مينا عادل فهيم',
    birth_date: '2015-03-14',
    gender: 'male',
    phone: '01012345678',
  };
  const mina5512 = async () =>
    (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '5512' } }),
      )
    ).id;

  it('continues the person Church Admin holds on a strong match nobody opens yet', async () => {
    const { person, res } = await writeProfile(MINA);
    const id = await mina5512();
    expect(res.body).toMatchObject({ outcome: 'linked', profile_id: id });
    const profiles = await profilesOf(person.bearer);
    expect(profiles.body.items.map((p: { id: string }) => p.id)).toEqual([id]);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.profileContact.findUnique({ where: { profileId: id } }),
      ),
    ).resolves.toMatchObject({ phone: '+201012345678' });
    expect(await classRefs()).toContain('5512');
  });

  it('opens a new profile when the matching one is already opened by someone else', async () => {
    await writeProfile(MINA);
    const { res } = await writeProfile(MINA);
    expect(res.body.outcome).toBe('linked');
    expect(res.body.profile_id).not.toBe(await mina5512());
  });

  it('refuses a written profile without the class link, half a profile, or a bad number', async () => {
    const person = await signedInAccount(app, owner);
    const send = (entry: object) =>
      http(app)
        .post('/v1/profiles/join')
        .set('Authorization', person.bearer)
        .send({ op_id: randomUUID(), ...entry });
    const noLink = await send(KATRINE).expect(422);
    expect(noLink.body.error.details.fields[0].field).toBe('invite');
    const half = await send({
      ...KATRINE,
      study_year: undefined,
      invite: await inviteToken(),
    }).expect(422);
    expect(half.body.error.details.fields[0].field).toBe('study_year');
    const badNumber = await send({
      ...KATRINE,
      father_phone: '123',
      invite: await inviteToken(),
    }).expect(422);
    expect(badNumber.body.error.details.fields[0].field).toBe('father_phone');
  });

  it('new_profile on approve is deprecated: nothing written waits, so it answers 422', async () => {
    const person = await signedInAccount(app, owner);
    const plain = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', person.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01299999999',
      })
      .expect(200);
    const res = await http(app)
      .post(`/v1/link-requests/${plain.body.request_id}/approve`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID(), new_profile: true })
      .expect(422);
    expect(res.body.error.details.fields[0].field).toBe('new_profile');
  });
});
