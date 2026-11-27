import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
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
 * S-080 (owner, 27 November 2026): the person writes their own profile from the class link;
 * the class servant accepts it, linking it to a person suggested from Church Admin or making
 * a new profile.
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

  const requests = (as = servant) =>
    http(app).get(`/v1/cohorts/${class8}/link-requests`).set('Authorization', as).expect(200);
  const approve = (id: string, body: object, as = servant) =>
    http(app)
      .post(`/v1/link-requests/${id}/approve`)
      .set('Authorization', as)
      .send({ op_id: randomUUID(), ...body });
  const mine = (bearer: string) =>
    http(app).get('/v1/profiles/join-requests').set('Authorization', bearer).expect(200);
  const profilesOf = (bearer: string) =>
    http(app).get('/v1/profiles').set('Authorization', bearer).expect(200);

  it('waits for the class servant, who makes it a new profile in the class', async () => {
    const { person, res } = await writeProfile();
    expect(res.body).toMatchObject({ outcome: 'pending', profile_id: null });
    expect((await mine(person.bearer)).body.items).toEqual([
      expect.objectContaining({ state: 'pending', source: 'written', name: KATRINE.name }),
    ]);

    const [request] = (await requests()).body.items as Record<string, unknown>[];
    expect(request).toMatchObject({
      id: res.body.request_id,
      state: 'pending',
      source: 'written',
      tier: 'weak',
      held: [],
      typed: { name: KATRINE.name, birth_date: KATRINE.birth_date },
      written: {
        gender: 'female',
        study_year: 8,
        phone: '+201223456789',
        father_phone: null,
        mother_phone: '+201009876543',
        cohort_id: class8,
      },
    });

    const approved = await approve(res.body.request_id as string, { new_profile: true }).expect(
      200,
    );
    expect(approved.body.state).toBe('approved');
    const personRef = approved.body.held[0].person_ref as string;
    expect(personRef).toMatch(/^core:/);

    // Her notebook opens on her school year's stage, and she is in the class.
    const profiles = await profilesOf(person.bearer);
    expect(profiles.body.items).toEqual([
      expect.objectContaining({ display_name: KATRINE.name, stage: 'prep', role: 'self' }),
    ]);
    expect((await mine(person.bearer)).body.items[0]).toMatchObject({
      state: 'approved',
      profile_id: profiles.body.items[0].id,
    });
    const summary = await http(app)
      .get(`/v1/cohorts/${class8}/summary`)
      .set('Authorization', servant)
      .expect(200);
    expect(summary.body.items.map((m: { person_ref: string }) => m.person_ref)).toContain(
      personRef,
    );

    // The servant may reach her (owner: optional data).
    const card = await http(app)
      .get(`/v1/people/${personRef}/summary`)
      .set('Authorization', servant)
      .expect(200);
    expect(card.body.contact).toEqual({
      birth_date: KATRINE.birth_date,
      phone: '+201223456789',
      father_phone: null,
      mother_phone: '+201009876543',
    });
  });

  it('suggests the person Church Admin holds; the servant links it to that person', async () => {
    const mina = {
      ...KATRINE,
      name: 'مينا عادل فهيم',
      birth_date: '2015-03-14',
      gender: 'male',
      phone: '01012345678',
    };
    const { person, res } = await writeProfile(mina);
    // Never linked at once, even with a strong match: the servant decides.
    expect(res.body.outcome).toBe('pending');
    const [request] = (await requests()).body.items as {
      held: { person_ref: string }[];
    }[];
    expect(request).toMatchObject({ source: 'written', tier: 'high' });
    expect(request!.held.map((h) => h.person_ref)).toEqual(['5512']);

    await approve(res.body.request_id as string, { person_ref: '5512' }).expect(200);
    const held = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.profile.findFirstOrThrow({ where: { personRef: '5512' } }),
    );
    const profiles = await profilesOf(person.bearer);
    expect(profiles.body.items.map((p: { id: string }) => p.id)).toEqual([held.id]);
    await expect(
      asSystem(owner, CHURCH_ID, (tx) =>
        tx.profileContact.findUnique({ where: { profileId: held.id } }),
      ),
    ).resolves.toMatchObject({ phone: '+201012345678' });
  });

  it('a rejected request opens nothing, and the person sees it was not accepted', async () => {
    const { person, res } = await writeProfile();
    await http(app)
      .post(`/v1/link-requests/${res.body.request_id}/reject`)
      .set('Authorization', servant)
      .send({ op_id: randomUUID() })
      .expect(200);
    expect((await mine(person.bearer)).body.items[0]).toMatchObject({
      state: 'rejected',
      profile_id: null,
    });
    expect((await profilesOf(person.bearer)).body.items).toEqual([]);
  });

  it('only the servants of that class decide it', async () => {
    const { res } = await writeProfile();
    const other = await servantSession(app, 'uid-901', '901');
    await approve(res.body.request_id as string, { new_profile: true }, other).expect(403);
  });

  it('tells the class servants a request waits, even with no one suggested', async () => {
    const { res } = await writeProfile();
    const event = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.outbox.findFirstOrThrow({ where: { type: 'link.requested' } }),
    );
    expect(event.payload).toEqual({
      request_id: res.body.request_id,
      profile_ids: [],
      cohort_ids: [class8],
    });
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

  it('new_profile only applies to a written profile', async () => {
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
    expect(plain.body.outcome).toBe('pending');
    const res = await approve(plain.body.request_id as string, { new_profile: true }).expect(422);
    expect(res.body.error.details.fields[0].field).toBe('new_profile');
  });
});
