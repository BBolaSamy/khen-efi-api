import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { PhoneHasher } from '../../src/modules/identity/application/phone-hasher';
import { dayToDate } from '../../src/platform/time/day';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

describe('S-050 integration key and people sync', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(() => resetDatabase(owner));

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const profileOf = (personRef: string) =>
    stored((tx) =>
      tx.profile.findUniqueOrThrow({
        where: { tenantId_personRef: { tenantId: CHURCH_ID, personRef } },
      }),
    );

  it('refuses a wrong key, no key and a user session with 401', async () => {
    await http(app)
      .put('/v1/integration/people/5512')
      .set('X-Integration-Key', 'wrong-key-wrong-key-wrong-key-wrong-key')
      .send(personBody())
      .expect(401);
    const none = await http(app).put('/v1/integration/people/5512').send(personBody()).expect(401);
    expect(none.body.error.code).toBe('unauthenticated');
    await http(app)
      .put('/v1/integration/people/5512')
      .set('Authorization', 'Bearer not-a-server-key')
      .send(personBody())
      .expect(401);
    await expect(stored((tx) => tx.profile.count())).resolves.toBe(0);
  });

  it('creates the profile of the person, on the stage of his study year', async () => {
    const res = await integrationPut(app, 'people/5512', personBody()).expect(200);
    expect(res.body).toEqual({ person_ref: '5512', applied: true, state: 'active' });
    const profile = await profileOf('5512');
    expect(profile).toMatchObject({
      displayName: 'مينا عادل فهيم',
      gender: 'male',
      birthDate: dayToDate('2015-03-14'),
      studyYear: 4,
      familyRef: 'fam-1',
      state: 'active',
    });
    const enrollment = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({
        where: { profileId: profile.id },
        include: { programVersion: { include: { program: true } } },
      }),
    );
    expect(enrollment.programVersion.program.stage).toBe('primary');
  });

  it('the same body twice changes nothing, and never duplicates the profile', async () => {
    await integrationPut(app, 'people/5512', personBody()).expect(200);
    const first = await profileOf('5512');
    const again = await integrationPut(app, 'people/5512', personBody()).expect(200);
    expect(again.body).toMatchObject({ applied: false });
    await expect(stored((tx) => tx.profile.count())).resolves.toBe(1);
    await expect(stored((tx) => tx.enrollment.count())).resolves.toBe(1);
    expect((await profileOf('5512')).updatedAt).toEqual(first.updatedAt);
  });

  it('applies a newer record and ignores an older one', async () => {
    await integrationPut(app, 'people/5512', personBody()).expect(200);
    await integrationPut(
      app,
      'people/5512',
      personBody({ name: 'مينا عادل فهيم جرجس', updated_at: '2026-11-21T10:00:00Z' }),
    ).expect(200);
    const late = await integrationPut(
      app,
      'people/5512',
      personBody({ name: 'اسم قديم', updated_at: '2026-11-20T08:00:00Z' }),
    ).expect(200);
    expect(late.body).toMatchObject({ applied: false });
    expect((await profileOf('5512')).displayName).toBe('مينا عادل فهيم جرجس');
  });

  it('keeps phones as HMAC only and drops the address', async () => {
    await integrationPut(
      app,
      'people/5512',
      personBody({
        phones: { self: ['٠١٢٢٣٣٤٤٥٥٦'], father: ['01012345678'], mother: ['not a phone'] },
        address: { street: 'شارع الكنيسة ١٢', city: 'القاهرة' },
      }),
    ).expect(200);
    const profile = await profileOf('5512');
    const phones = await stored((tx) =>
      tx.personPhone.findMany({ where: { profileId: profile.id } }),
    );
    const hasher = app.get(PhoneHasher);
    expect(phones.map((p) => [p.relation, p.phoneHash]).sort()).toEqual(
      [
        ['father', hasher.hash('01012345678')],
        ['self', hasher.hash('01223344556')],
      ].sort(),
    );
    const everything = JSON.stringify({ profile, phones });
    expect(everything).not.toContain('01012345678');
    expect(everything).not.toContain('1223344556');
    expect(everything).not.toContain('شارع');
  });

  it('archives a person flagged deleted and keeps his spiritual data', async () => {
    await integrationPut(app, 'people/5512', personBody()).expect(200);
    const profile = await profileOf('5512');
    await stored(async (tx) => {
      const { programVersionId } = await tx.enrollment.findFirstOrThrow({
        where: { profileId: profile.id },
      });
      await tx.dayLog.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: profile.id,
          day: dayToDate('2026-11-20'),
          programVersionId,
          marks: { bible: 2 },
          complete: false,
        },
      });
    });
    const res = await integrationPut(
      app,
      'people/5512',
      personBody({ deleted: true, updated_at: '2026-11-21T11:00:00Z' }),
    ).expect(200);
    expect(res.body).toMatchObject({ applied: true, state: 'archived' });
    expect((await profileOf('5512')).state).toBe('archived');
    await expect(
      stored((tx) => tx.dayLog.count({ where: { profileId: profile.id } })),
    ).resolves.toBe(1);
  });

  it('records the last accepted updated_at per record in sync_state', async () => {
    await integrationPut(app, 'people/5512', personBody()).expect(200);
    await integrationPut(
      app,
      'people/7781',
      personBody({ name: 'مريم عادل فهيم', gender: 'female' }),
    ).expect(200);
    await integrationPut(
      app,
      'people/5512',
      personBody({ updated_at: '2026-11-21T12:00:00Z' }),
    ).expect(200);
    const rows = await stored((tx) => tx.syncState.findMany({ orderBy: { ref: 'asc' } }));
    expect(rows.map((r) => [r.kind, r.ref, r.updatedAt.toISOString()])).toEqual([
      ['person', '5512', '2026-11-21T12:00:00.000Z'],
      ['person', '7781', '2026-11-21T09:00:00.000Z'],
    ]);
  });

  it('refuses a malformed record with 422', async () => {
    const res = await integrationPut(
      app,
      'people/5512',
      personBody({ updated_at: 'yesterday' }),
    ).expect(422);
    expect(res.body.error.code).toBe('validation_failed');
    await integrationPut(app, 'people/5512', personBody({ gender: 'x' })).expect(422);
  });
});
