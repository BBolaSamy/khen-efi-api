import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import * as logging from '../../src/platform/logging/logger';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ADMIN_PROJECT, clearEmulator, signedIn } from './firebase-tokens';
import { http } from './http';
import {
  CHURCH_ID,
  INTEGRATION_KEY,
  integrationPut,
  personBody,
  servantSession,
} from './integration';

/**
 * QA scenario C-1: the sync from Church Admin, lived as Church Admin's sync function lives
 * it. A church's records arrive out of order, then change over several days: people are
 * corrected (with late and stale copies), archived and restored, servants' scopes change,
 * members move class and stage, users wait for their person, move person, are disabled and
 * approved again, and the nightly reconciliation compares both sides.
 * Docs: docs/church-admin-sync.md, design section 12, assumptions 72-88, 109-110.
 */
describe('QA C-1 the sync from Church Admin', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await clearEmulator(CHURCH_ADMIN_PROJECT);
    app.get(RateLimiter).reset();
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const at = (day: number, hour = 9) =>
    `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;
  const put = (path: string, body: object) => integrationPut(app, path, body);
  const servantPerson = (ref: string, name: string, day = 21) =>
    put(
      `people/${ref}`,
      personBody({ name, study_year: null, family_ref: null, phones: {}, updated_at: at(day) }),
    ).expect(200);
  const cohortId = async (ref: string) =>
    (await stored((tx) => tx.cohort.findFirstOrThrow({ where: { externalRef: ref } }))).id;
  const profileOf = (personRef: string) =>
    stored((tx) =>
      tx.profile.findUniqueOrThrow({
        where: { tenantId_personRef: { tenantId: CHURCH_ID, personRef } },
      }),
    );
  const stageOf = async (personRef: string) => {
    const p = await profileOf(personRef);
    const e = await stored((tx) =>
      tx.enrollment.findFirst({
        where: { profileId: p.id, endedAt: null },
        include: { programVersion: { include: { program: true } } },
      }),
    );
    // No enrollment: the profile is on no stage yet.
    return e?.programVersion.program.stage ?? null;
  };
  const summaryRefs = async (bearer: string, cohort: string) => {
    const res = await http(app)
      .get(`/v1/cohorts/${cohort}/summary`)
      .set('Authorization', bearer)
      .expect(200);
    return (res.body.items as { person_ref: string }[]).map((i) => i.person_ref);
  };
  const exchange = async (uid: string, clientApp = 'church-admin') =>
    http(app)
      .post('/v1/auth/exchange')
      .send({ id_token: await signedIn(CHURCH_ADMIN_PROJECT, uid), client_app: clientApp });
  const reconcile = (body: object) =>
    http(app)
      .post('/v1/integration/reconcile')
      .set('X-Integration-Key', INTEGRATION_KEY)
      .send(body);
  const counts = async () =>
    (
      await http(app)
        .get('/v1/integration/counts')
        .set('X-Integration-Key', INTEGRATION_KEY)
        .expect(200)
    ).body as Record<string, number>;

  it('a week of a church: records out of order, corrections, archive, scope and class changes', async () => {
    // Day 1, the first migration in a bad order: the class before its service.
    const cls = await put('cohorts/class-4a', {
      name: 'فصل رابعة ابتدائي',
      kind: 'class',
      parent_ref: 'svc-primary',
      updated_at: at(21),
    }).expect(200);
    expect(cls.body).toEqual({ ref: 'class-4a', applied: true, state: 'active' });
    const mina = await put('people/5512', personBody({ updated_at: at(21) })).expect(200);
    expect(mina.body).toEqual({ person_ref: '5512', applied: true, state: 'active' });
    // A new person starts on his study year's stage (assumption 74): 4 is primary.
    expect(await stageOf('5512')).toBe('primary');
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
      updated_at: at(21),
    }).expect(200);
    await put('cohorts/svc-primary', {
      name: 'خدمة ابتدائي',
      kind: 'service',
      updated_at: at(21),
    }).expect(200);
    const mariamBody = {
      name: 'مريم سامح عزيز',
      gender: 'female',
      birth_date: '2016-01-10',
      family_ref: 'fam-2',
      phones: { mother: ['01155555555'] },
    };
    await put('people/5513', personBody({ ...mariamBody, updated_at: at(21) })).expect(200);
    await put('assignments/m-5513', {
      kind: 'membership',
      person_ref: '5513',
      cohort_ref: 'class-4a',
      updated_at: at(21),
    }).expect(200);
    await servantPerson('900', 'بيشوي سمير حنا');
    await servantPerson('950', 'أبونا يوحنا فايز');
    // The boys' servant of the whole primary service.
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'svc-primary',
      scope: { gender: 'male', study_year: null },
      permissions: ['view', 'set_rule'],
      updated_at: at(21),
    }).expect(200);
    await put('assignments/a-950', {
      kind: 'priest',
      person_ref: '950',
      updated_at: at(21),
    }).expect(200);
    const servant = await servantSession(app, 'uid-900', '900');
    const priest = await servantSession(app, 'uid-950', '950');
    const class4a = await cohortId('class-4a');
    const service = await cohortId('svc-primary');

    // He follows the service and the class under it, and only boys.
    const cohorts = await http(app).get('/v1/cohorts').set('Authorization', servant).expect(200);
    expect((cohorts.body.items as { ref: string }[]).map((c) => c.ref).sort()).toEqual([
      'class-4a',
      'svc-primary',
    ]);
    expect(await summaryRefs(servant, class4a)).toEqual(['5512']);
    expect(await summaryRefs(servant, service)).toEqual(['5512']);
    expect(await summaryRefs(priest, class4a)).toEqual(['5512', '5513']);

    // Day 2: a correction of Mina, then a late copy of the old record (stale) arrives.
    const corrected = await put(
      'people/5512',
      personBody({
        name: 'مينا عادل فهيم جرجس',
        phones: { father: ['0122 333 4444'] },
        updated_at: at(22),
      }),
    ).expect(200);
    expect(corrected.body).toEqual({ person_ref: '5512', applied: true, state: 'active' });
    const stale = await put('people/5512', personBody({ updated_at: at(21, 10) })).expect(200);
    expect(stale.body).toEqual({ person_ref: '5512', applied: false, state: null });
    expect((await profileOf('5512')).displayName).toBe('مينا عادل فهيم جرجس');
    // The numbers are replaced, not added: only the new father's number is held.
    const minaId = (await profileOf('5512')).id;
    const minaPhones = await stored((tx) =>
      tx.personPhone.findMany({ where: { profileId: minaId } }),
    );
    expect(minaPhones.map((p) => p.relation)).toEqual(['father']);

    // A guardian with the old number finds him only by name and birth date: pending.
    const oldPhone = await signedInAccount(app, owner);
    const pending = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', oldPhone.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '01012345678',
      })
      .expect(200);
    expect(pending.body.outcome).toBe('pending');
    // The father with the new number (written another way) is linked at once.
    const father = await signedInAccount(app, owner);
    const linked = await http(app)
      .post('/v1/profiles/join')
      .set('Authorization', father.bearer)
      .send({
        op_id: randomUUID(),
        name: 'مينا عادل فهيم',
        birth_date: '2015-03-14',
        phone: '+201223334444',
      })
      .expect(200);
    expect(linked.body.outcome).toBe('linked');
    await app.get(OutboxWorker).drain(200);

    // Day 3: Mariam is deleted in Church Admin, then restored the day after.
    const archived = await put(
      'people/5513',
      personBody({ ...mariamBody, deleted: true, updated_at: at(23) }),
    ).expect(200);
    expect(archived.body).toEqual({ person_ref: '5513', applied: true, state: 'archived' });
    expect(await summaryRefs(priest, class4a)).toEqual(['5512']);
    const gone = await http(app)
      .get('/v1/people/5513/summary')
      .set('Authorization', priest)
      .expect(404);
    expect(gone.body.error.code).toBe('person_not_synced');
    const restored = await put(
      'people/5513',
      personBody({ ...mariamBody, updated_at: at(24) }),
    ).expect(200);
    expect(restored.body.state).toBe('active');
    expect(await summaryRefs(priest, class4a)).toEqual(['5512', '5513']);

    // Day 4: the servant now serves the girls; a stale copy of his old scope changes nothing.
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'svc-primary',
      scope: { gender: 'female', study_year: null },
      permissions: ['view', 'set_rule'],
      updated_at: at(24),
    }).expect(200);
    const late = await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'svc-primary',
      scope: { gender: 'male', study_year: null },
      permissions: ['view', 'set_rule'],
      updated_at: at(23),
    }).expect(200);
    expect(late.body).toEqual({ ref: 'a-900', applied: false, state: null });
    expect(await summaryRefs(servant, class4a)).toEqual(['5513']);
    await http(app).get('/v1/people/5512/summary').set('Authorization', servant).expect(403);

    // Day 5: Mina moves to a prep class: his stage follows the class (assumption 87).
    await put('cohorts/class-p8', {
      name: 'تانية إعدادي',
      kind: 'class',
      study_year: 8,
      updated_at: at(25),
    }).expect(200);
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-p8',
      updated_at: at(25),
    }).expect(200);
    await app.get(OutboxWorker).drain(200);
    expect(await stageOf('5512')).toBe('prep');
    const minaNow = await http(app)
      .get('/v1/people/5512/summary')
      .set('Authorization', priest)
      .expect(200);
    expect(minaNow.body).toMatchObject({ person_ref: '5512', linked: true, stage: 'prep' });
    expect(await summaryRefs(priest, class4a)).toEqual(['5513']);
    expect(await summaryRefs(priest, await cohortId('class-p8'))).toEqual(['5512']);
    expect(await counts()).toEqual({ people: 4, users: 2, cohorts: 3, assignments: 4 });

    // Day 6: the servant's assignment is removed: the permission goes at once.
    const removed = await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'svc-primary',
      deleted: true,
      updated_at: at(26),
    }).expect(200);
    expect(removed.body).toEqual({ ref: 'a-900', applied: true, state: 'removed' });
    const none = await http(app).get('/v1/cohorts').set('Authorization', servant).expect(200);
    expect(none.body.items).toEqual([]);
    await http(app).get(`/v1/cohorts/${class4a}/summary`).set('Authorization', servant).expect(403);
    await http(app).get('/v1/people/5513/summary').set('Authorization', servant).expect(403);
  });

  it('an archived service stops covering its classes, and a restored one covers them again', async () => {
    await put('cohorts/svc-primary', {
      name: 'ابتدائي',
      kind: 'service',
      updated_at: at(21),
    }).expect(200);
    await put('cohorts/class-4a', {
      name: 'رابعة',
      kind: 'class',
      parent_ref: 'svc-primary',
      study_year: 4,
      updated_at: at(21),
    }).expect(200);
    await put('people/5512', personBody({ updated_at: at(21) })).expect(200);
    await servantPerson('900', 'بيشوي سمير حنا');
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
      updated_at: at(21),
    }).expect(200);
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'svc-primary',
      permissions: ['view'],
      updated_at: at(21),
    }).expect(200);
    const servant = await servantSession(app, 'uid-900', '900');
    const class4a = await cohortId('class-4a');
    expect(await summaryRefs(servant, class4a)).toEqual(['5512']);

    const archived = await put('cohorts/svc-primary', {
      name: 'ابتدائي',
      kind: 'service',
      deleted: true,
      updated_at: at(22),
    }).expect(200);
    expect(archived.body).toEqual({ ref: 'svc-primary', applied: true, state: 'archived' });
    const after = await http(app).get('/v1/cohorts').set('Authorization', servant).expect(200);
    expect(after.body.items).toEqual([]);
    await http(app).get(`/v1/cohorts/${class4a}/summary`).set('Authorization', servant).expect(403);
    await http(app).get('/v1/people/5512/summary').set('Authorization', servant).expect(403);

    await put('cohorts/svc-primary', {
      name: 'ابتدائي',
      kind: 'service',
      updated_at: at(23),
    }).expect(200);
    expect(await summaryRefs(servant, class4a)).toEqual(['5512']);
  });

  it('a servant assignment waits for its person, then its cohort, and applies when both arrive', async () => {
    const first = await put('assignments/a-901', {
      kind: 'servant',
      person_ref: '901',
      cohort_ref: 'class-9',
      permissions: ['view'],
      updated_at: at(21),
    }).expect(202);
    expect(first.body).toEqual({ ref: 'a-901', applied: true, state: 'waiting_for_person' });
    await servantPerson('901', 'مارك فادي سليم');
    const waiting = await stored((tx) => tx.pendingRecord.findMany());
    expect(waiting).toEqual([
      expect.objectContaining({
        kind: 'assignment',
        ref: 'a-901',
        waitsKind: 'cohort',
        waitsRef: 'class-9',
      }),
    ]);
    await expect(stored((tx) => tx.supervision.count())).resolves.toBe(0);
    await put('cohorts/class-9', {
      name: 'تالتة إعدادي',
      kind: 'class',
      study_year: 9,
      updated_at: at(21),
    }).expect(200);
    await expect(stored((tx) => tx.pendingRecord.count())).resolves.toBe(0);
    const rows = await stored((tx) => tx.supervision.findMany());
    expect(rows).toEqual([
      expect.objectContaining({ assignmentRef: 'a-901', scope: 'cohort', permissions: ['view'] }),
    ]);

    // Removed in Church Admin while it still waited: nothing is left of it.
    await put('assignments/m-5599', {
      kind: 'membership',
      person_ref: '5599',
      cohort_ref: 'class-9',
      updated_at: at(21),
    }).expect(202);
    const gone = await put('assignments/m-5599', {
      kind: 'membership',
      person_ref: '5599',
      cohort_ref: 'class-9',
      deleted: true,
      updated_at: at(22),
    }).expect(200);
    expect(gone.body.state).toBe('removed');
    await put('people/5599', personBody({ name: 'يوسف رامي نبيل', updated_at: at(22) })).expect(
      200,
    );
    await expect(stored((tx) => tx.cohortMember.count())).resolves.toBe(0);
  });

  it('a user: kept until his person arrives, moves person, is disabled, comes back as admin', async () => {
    const waiting = await put('users/uid-777', {
      person_ref: '777',
      state: 'approved',
      updated_at: at(21),
    }).expect(202);
    expect(waiting.body).toEqual({ uid: 'uid-777', applied: true, state: 'waiting_for_person' });
    const notYet = await exchange('uid-777');
    expect(notYet.status).toBe(403);
    expect(notYet.body.error.code).toBe('user_not_provisioned');

    await servantPerson('777', 'فادي نبيل شكري');
    const first = await exchange('uid-777');
    expect(first.status).toBe(200);
    const bearer = `Bearer ${first.body.access_token as string}`;
    const mine = await http(app).get('/v1/profiles').set('Authorization', bearer).expect(200);
    expect(mine.body.items).toEqual([
      expect.objectContaining({ display_name: 'فادي نبيل شكري', role: 'self', stage: 'servant' }),
    ]);

    // Church Admin linked the user to another person (assumption 79): his notebook moves.
    await servantPerson('778', 'فادي نبيل شكري حنا', 22);
    await put('users/uid-777', {
      person_ref: '778',
      state: 'approved',
      updated_at: at(22),
    }).expect(200);
    const moved = await http(app).get('/v1/profiles').set('Authorization', bearer).expect(200);
    expect(moved.body.items).toEqual([
      expect.objectContaining({
        display_name: 'فادي نبيل شكري حنا',
        role: 'self',
        stage: 'servant',
      }),
    ]);

    // Pending again in Church Admin: the refresh is refused, no new session.
    const off = await put('users/uid-777', {
      person_ref: '778',
      state: 'pending',
      updated_at: at(23),
    }).expect(200);
    expect(off.body).toEqual({ uid: 'uid-777', applied: true, state: 'disabled' });
    await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: first.body.refresh_token })
      .expect(401);
    expect((await exchange('uid-777')).status).toBe(401);

    // Approved again, with the admin permission: Church Admin and the dashboard.
    await put('users/uid-777', {
      person_ref: '778',
      state: 'approved',
      admin: true,
      updated_at: at(24),
    }).expect(200);
    expect((await exchange('uid-777')).status).toBe(200);
    const dash = await exchange('uid-777', 'core-admin');
    expect(dash.status).toBe(200);
    const dashBearer = `Bearer ${dash.body.access_token as string}`;
    await http(app).get('/v1/admin/features').set('Authorization', dashBearer).expect(200);
    // The admin permission removed: the dashboard refuses him at once.
    await put('users/uid-777', {
      person_ref: '778',
      state: 'approved',
      admin: false,
      updated_at: at(25),
    }).expect(200);
    await http(app).get('/v1/admin/features').set('Authorization', dashBearer).expect(403);
  });

  it('the nightly reconciliation does not report records Church Admin deleted with deleted: true', async () => {
    // Church Admin sends three people and two memberships, then deletes one of each the
    // documented way (deleted: true). Its nightly reconciliation sends what it still holds.
    for (const ref of ['5512', '5514', '5599']) {
      await put(`people/${ref}`, personBody({ updated_at: at(21) })).expect(200);
    }
    await put('cohorts/class-4a', {
      name: 'رابعة',
      kind: 'class',
      study_year: 4,
      updated_at: at(21),
    }).expect(200);
    for (const ref of ['5512', '5599']) {
      await put(`assignments/m-${ref}`, {
        kind: 'membership',
        person_ref: ref,
        cohort_ref: 'class-4a',
        updated_at: at(21),
      }).expect(200);
    }
    await put('people/5599', personBody({ deleted: true, updated_at: at(22) })).expect(200);
    await put('assignments/m-5599', {
      kind: 'membership',
      person_ref: '5599',
      cohort_ref: 'class-4a',
      deleted: true,
      updated_at: at(22),
    }).expect(200);

    const error = jest.spyOn(logging.logger, 'error');
    try {
      const people = await reconcile({
        run_id: randomUUID(),
        kind: 'person',
        items: [
          { ref: '5512', updated_at: at(21) },
          { ref: '5514', updated_at: at(21) },
        ],
        last_page: true,
        after_resend: true,
      }).expect(200);
      // docs/church-admin-sync.md: `extra` is what the Core holds that was not sent,
      // "deleted in Church Admin without deleted: true?". 5599 was deleted WITH it.
      expect(people.body).toEqual({ missing: [], stale: [], extra: [], done: true });
      const memberships = await reconcile({
        run_id: randomUUID(),
        kind: 'assignment',
        items: [{ ref: 'm-5512', updated_at: at(21) }],
        last_page: true,
        after_resend: true,
      }).expect(200);
      expect(memberships.body).toEqual({ missing: [], stale: [], extra: [], done: true });
      // Nothing is left to resend, so no alert is raised.
      expect(error).not.toHaveBeenCalledWith(
        expect.anything(),
        'reconciliation: differences remain after the resend',
      );
    } finally {
      error.mockRestore();
    }
  });

  it('records deleted with deleted: true are accepted and still counted, as Church Admin keeps them', async () => {
    for (const ref of ['5512', '5599']) {
      await put(`people/${ref}`, personBody({ updated_at: at(21) })).expect(200);
    }
    for (const ref of ['class-4a', 'class-old']) {
      await put(`cohorts/${ref}`, {
        name: ref,
        kind: 'class',
        study_year: 4,
        updated_at: at(21),
      }).expect(200);
    }
    for (const ref of ['5512', '5599']) {
      await put(`assignments/m-${ref}`, {
        kind: 'membership',
        person_ref: ref,
        cohort_ref: 'class-4a',
        updated_at: at(21),
      }).expect(200);
    }
    await put('people/5599', personBody({ deleted: true, updated_at: at(22) })).expect(200);
    await put('assignments/m-5599', {
      kind: 'membership',
      person_ref: '5599',
      cohort_ref: 'class-4a',
      deleted: true,
      updated_at: at(22),
    }).expect(200);
    await put('cohorts/class-old', {
      name: 'class-old',
      kind: 'class',
      deleted: true,
      updated_at: at(22),
    }).expect(200);

    // Church Admin keeps what it deletes (owner, 30 November 2026), so the counts keep the
    // records deleted with deleted: true, archived in the Core (C2).
    expect(await counts()).toEqual({ people: 2, users: 0, cohorts: 2, assignments: 2 });
  });

  it('a run takes pages of one kind only, and a finished run takes no more', async () => {
    await put('people/5512', personBody({ updated_at: at(21) })).expect(200);
    const runId = randomUUID();
    const one = await reconcile({
      run_id: runId,
      kind: 'person',
      items: [{ ref: '5512', updated_at: at(22) }],
      last_page: false,
    }).expect(200);
    expect(one.body).toEqual({ missing: [], stale: ['5512'], extra: null, done: false });
    const other = await reconcile({
      run_id: runId,
      kind: 'user',
      items: [],
      last_page: true,
    }).expect(409);
    expect(other.body.error.code).toBe('conflict');
    // Resent, the person is no longer stale; the run ends with nothing extra.
    await put('people/5512', personBody({ updated_at: at(22) })).expect(200);
    const last = await reconcile({
      run_id: runId,
      kind: 'person',
      items: [],
      last_page: true,
    }).expect(200);
    expect(last.body).toEqual({ missing: [], stale: [], extra: [], done: true });
    await reconcile({ run_id: runId, kind: 'person', items: [], last_page: true }).expect(409);
  });

  it("a class without a study year takes its service's, whichever arrives first", async () => {
    // docs/church-admin-sync.md: "a class without one takes its service's" and "A class may
    // arrive before its service". Order does not matter, so both orders give one stage.
    const service = { name: 'خدمة إعدادي', kind: 'service', study_year: 8, updated_at: at(21) };
    const klass = {
      name: 'فصل مار مرقس',
      kind: 'class',
      parent_ref: 'svc-prep',
      updated_at: at(21),
    };
    const membership = (ref: string, person: string) =>
      put(`assignments/${ref}`, {
        kind: 'membership',
        person_ref: person,
        cohort_ref: 'class-mark',
        updated_at: at(21),
      });
    // The service first: the member is put on prep.
    await put('cohorts/svc-prep', service).expect(200);
    await put('cohorts/class-mark', klass).expect(200);
    await put('people/5512', personBody({ study_year: null, updated_at: at(21) })).expect(200);
    await membership('m-5512', '5512').expect(200);
    expect(await stageOf('5512')).toBe('prep');

    // The class and its member before the service.
    await resetDatabase(owner);
    await put('cohorts/class-mark', klass).expect(200);
    await put('people/5512', personBody({ study_year: null, updated_at: at(21) })).expect(200);
    await membership('m-5512', '5512').expect(200);
    await put('cohorts/svc-prep', service).expect(200);
    await app.get(OutboxWorker).drain(200);
    expect(await stageOf('5512')).toBe('prep');
  });

  it("a class's study year changed in Church Admin moves its members to that year's stage", async () => {
    await put('cohorts/class-st-george', {
      name: 'فصل مار جرجس',
      kind: 'class',
      study_year: 6,
      updated_at: at(21),
    }).expect(200);
    await put('people/5512', personBody({ study_year: 6, updated_at: at(21) })).expect(200);
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-st-george',
      updated_at: at(21),
    }).expect(200);
    expect(await stageOf('5512')).toBe('primary');
    // The year rolls (design section 8, "Moving between stages"): the class is now first
    // prep. "study_year ... sets the stage of the members" (docs/church-admin-sync.md).
    await put('cohorts/class-st-george', {
      name: 'فصل مار جرجس',
      kind: 'class',
      study_year: 7,
      updated_at: at(22),
    }).expect(200);
    await app.get(OutboxWorker).drain(200);
    expect(await stageOf('5512')).toBe('prep');
  });

  it('sacrament dates from Church Admin: added once, and kept for a person not synced yet', async () => {
    // Kept until the person arrives (S-087, owner 30 November 2026), then recorded.
    const early = await integrationPut(app, 'people/5512/sacraments', {
      sacraments: [{ kind: 'communion', date: '2026-11-15' }],
    }).expect(202);
    expect(early.body).toEqual({ person_ref: '5512', added: 0, waiting: true });
    await put('people/5512', personBody({ updated_at: at(21) })).expect(200);
    const dates = {
      sacraments: [
        { kind: 'communion', date: '2026-11-15' },
        { kind: 'confession', date: '2026-11-01' },
      ],
    };
    // The communion kept before the person arrived was recorded on arrival: one date is new.
    expect((await put('people/5512/sacraments', dates).expect(200)).body).toEqual({
      person_ref: '5512',
      added: 1,
      waiting: false,
    });
    expect((await put('people/5512/sacraments', dates).expect(200)).body.added).toBe(0);
    const rows = await stored((tx) =>
      tx.sacramentEvent.findMany({
        select: { kind: true, source: true },
        orderBy: { kind: 'asc' },
      }),
    );
    expect(rows).toEqual([
      { kind: 'communion', source: 'church_admin' },
      { kind: 'confession', source: 'church_admin' },
    ]);
  });

  it('a servant limited to one study year of a service follows that year in every class only', async () => {
    await put('cohorts/svc-prep', { name: 'إعدادي', kind: 'service', updated_at: at(21) }).expect(
      200,
    );
    for (const [ref, year] of [
      ['class-8a', 8],
      ['class-8b', 8],
      ['class-9', 9],
    ] as const) {
      await put(`cohorts/${ref}`, {
        name: ref,
        kind: 'class',
        parent_ref: 'svc-prep',
        study_year: year,
        updated_at: at(21),
      }).expect(200);
    }
    const people: [string, string, number, string][] = [
      ['5512', 'مينا عادل فهيم', 8, 'class-8a'],
      ['5513', 'مارك عادل نصيف', 8, 'class-8b'],
      ['5514', 'يوسف ماجد رزق', 9, 'class-9'],
    ];
    for (const [ref, name, year, cohort] of people) {
      await put(
        `people/${ref}`,
        personBody({
          name,
          study_year: year,
          family_ref: `f-${ref}`,
          phones: {},
          updated_at: at(21),
        }),
      ).expect(200);
      await put(`assignments/m-${ref}`, {
        kind: 'membership',
        person_ref: ref,
        cohort_ref: cohort,
        updated_at: at(21),
      }).expect(200);
    }
    await servantPerson('900', 'بيشوي سمير حنا');
    await put('assignments/a-900', {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'svc-prep',
      scope: { gender: null, study_year: 8 },
      permissions: ['view'],
      updated_at: at(21),
    }).expect(200);
    const servant = await servantSession(app, 'uid-900', '900');
    expect(await summaryRefs(servant, await cohortId('svc-prep'))).toEqual(['5512', '5513']);
    expect(await summaryRefs(servant, await cohortId('class-9'))).toEqual([]);
    await http(app).get('/v1/people/5514/summary').set('Authorization', servant).expect(403);
    await http(app).get('/v1/people/5513/summary').set('Authorization', servant).expect(200);
    // Church Admin moves Mark to third prep: he leaves this servant's scope at once.
    await put(
      'people/5513',
      personBody({
        name: 'مارك عادل نصيف',
        study_year: 9,
        family_ref: 'f-5513',
        phones: {},
        updated_at: at(22),
      }),
    ).expect(200);
    await http(app).get('/v1/people/5513/summary').set('Authorization', servant).expect(403);
  });
});
