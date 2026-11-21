import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { ProgramsService } from '../../src/modules/programs';
import { Action, SupervisionService } from '../../src/modules/supervision';
import { SystemWork } from '../../src/platform/database/system-work';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-052 cohorts, memberships and assignments', () => {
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
  const system = <T>(fn: () => Promise<T>) => app.get(SystemWork).forTenant(CHURCH_ID, fn);

  const person = (ref: string, over: Record<string, unknown> = {}) =>
    integrationPut(app, `people/${ref}`, personBody({ study_year: null, ...over })).expect(200);
  const cohort = (ref: string, over: Record<string, unknown> = {}) =>
    integrationPut(app, `cohorts/${ref}`, { name: ref, kind: 'class', updated_at: AT, ...over });
  const assign = (ref: string, body: Record<string, unknown>) =>
    integrationPut(app, `assignments/${ref}`, { updated_at: AT, ...body });
  const profileId = async (ref: string) =>
    (
      await stored((tx) =>
        tx.profile.findUniqueOrThrow({
          where: { tenantId_personRef: { tenantId: CHURCH_ID, personRef: ref } },
        }),
      )
    ).id;
  const may = async (follower: string, target: string, action: Action = 'view') => {
    const [f, t] = [await profileId(follower), await profileId(target)];
    return system(() => app.get(SupervisionService).mayFollow(CHURCH_ID, f, t, action));
  };
  const stage = async (ref: string) => {
    const id = await profileId(ref);
    return system(() => app.get(ProgramsService).currentStage(id));
  };

  /** A primary service with classes for years 4 and 5, and their people. */
  async function church() {
    await cohort('svc-primary', { kind: 'service' }).expect(200);
    await cohort('class-4a', { parent_ref: 'svc-primary', study_year: 4 }).expect(200);
    await cohort('class-5b', { parent_ref: 'svc-primary', study_year: 5 }).expect(200);
    await person('boy-4', { gender: 'male', study_year: 4 });
    await person('girl-4', { name: 'مريم عادل فهيم', gender: 'female', study_year: 4 });
    await person('boy-5', { name: 'كيرلس نبيل سمعان', gender: 'male', study_year: 5 });
    for (const s of ['servant-4', 'servant-5', 'leader', 'priest']) {
      await person(s, { name: 'بيشوي سمير حنا' });
    }
    await assign('m-boy-4', {
      kind: 'membership',
      person_ref: 'boy-4',
      cohort_ref: 'class-4a',
    }).expect(200);
    await assign('m-girl-4', {
      kind: 'membership',
      person_ref: 'girl-4',
      cohort_ref: 'class-4a',
    }).expect(200);
    await assign('m-boy-5', {
      kind: 'membership',
      person_ref: 'boy-5',
      cohort_ref: 'class-5b',
    }).expect(200);
  }

  it('stores cohorts, memberships and supervision rows', async () => {
    await church();
    await assign('a-servant-4', {
      kind: 'servant',
      person_ref: 'servant-4',
      cohort_ref: 'class-4a',
      scope: { gender: 'male' },
      permissions: ['view', 'set_rule'],
    }).expect(200);
    await expect(stored((tx) => tx.cohort.count())).resolves.toBe(3);
    await expect(stored((tx) => tx.cohortMember.count())).resolves.toBe(3);
    const rows = await stored((tx) => tx.supervision.findMany());
    expect(rows).toEqual([
      expect.objectContaining({
        assignmentRef: 'a-servant-4',
        profileId: await profileId('servant-4'),
        scope: 'cohort',
        gender: 'male',
        permissions: ['view', 'set_rule'],
      }),
    ]);
  });

  it("a servant follows his class's members within the scope of his assignment", async () => {
    await church();
    await assign('a-servant-4', {
      kind: 'servant',
      person_ref: 'servant-4',
      cohort_ref: 'class-4a',
      scope: { gender: 'male' },
      permissions: ['view', 'set_rule'],
    }).expect(200);
    expect(await may('servant-4', 'boy-4')).toBe(true);
    expect(await may('servant-4', 'boy-4', 'set_rule')).toBe(true);
    expect(await may('servant-4', 'girl-4')).toBe(false); // boys only
    expect(await may('servant-4', 'boy-5')).toBe(false); // another class
  });

  it('an assignment on a service covers the classes under it; view alone does not set the rule', async () => {
    await church();
    await assign('a-servant-5', {
      kind: 'servant',
      person_ref: 'servant-5',
      cohort_ref: 'svc-primary',
      scope: { study_year: 5 },
      permissions: ['view'],
    }).expect(200);
    expect(await may('servant-5', 'boy-5')).toBe(true);
    expect(await may('servant-5', 'boy-5', 'set_rule')).toBe(false);
    expect(await may('servant-5', 'boy-4')).toBe(false); // year 4
  });

  it("follow_servants lets the leader view the service's servants, and only that", async () => {
    await church();
    await assign('a-servant-4', {
      kind: 'servant',
      person_ref: 'servant-4',
      cohort_ref: 'class-4a',
      permissions: ['view'],
    }).expect(200);
    await assign('a-leader', {
      kind: 'servant',
      person_ref: 'leader',
      cohort_ref: 'svc-primary',
      permissions: ['follow_servants'],
    }).expect(200);
    expect(await may('leader', 'servant-4')).toBe(true);
    expect(await may('leader', 'servant-4', 'set_rule')).toBe(false);
    expect(await may('leader', 'boy-4')).toBe(false);
  });

  it("the priest's role views and sets the rule of every servant and makhdoum", async () => {
    await church();
    const res = await assign('a-priest', { kind: 'priest', person_ref: 'priest' }).expect(200);
    expect(res.body).toEqual({ ref: 'a-priest', applied: true, state: 'active' });
    for (const target of ['boy-4', 'girl-4', 'boy-5', 'servant-4']) {
      expect(await may('priest', target)).toBe(true);
      expect(await may('priest', target, 'set_rule')).toBe(true);
    }
  });

  it('removing an assignment removes the permission at once', async () => {
    await church();
    const servant = {
      kind: 'servant',
      person_ref: 'servant-4',
      cohort_ref: 'class-4a',
      permissions: ['view'],
    };
    await assign('a-servant-4', servant).expect(200);
    expect(await may('servant-4', 'boy-4')).toBe(true);
    const res = await assign('a-servant-4', {
      ...servant,
      deleted: true,
      updated_at: '2026-11-21T10:00:00Z',
    }).expect(200);
    expect(res.body).toMatchObject({ state: 'removed' });
    expect(await may('servant-4', 'boy-4')).toBe(false);
    await expect(stored((tx) => tx.supervision.count())).resolves.toBe(0);
  });

  it("a makhdoum's membership sets the stage program of his profile", async () => {
    await church();
    expect(await stage('boy-4')).toBe('primary');
    await cohort('class-prep-2', { study_year: 8 }).expect(200);
    await assign('m-boy-4', {
      kind: 'membership',
      person_ref: 'boy-4',
      cohort_ref: 'class-prep-2',
      updated_at: '2026-11-21T10:00:00Z',
    }).expect(200);
    expect(await stage('boy-4')).toBe('prep');
    await expect(
      stored((tx) => tx.cohortMember.count({ where: { assignmentRef: 'm-boy-4' } })),
    ).resolves.toBe(1);
  });

  it('a servant who is a member of a meeting keeps his servant program', async () => {
    await church();
    await integrationPut(app, 'users/uid-servant-4', {
      person_ref: 'servant-4',
      state: 'approved',
      updated_at: AT,
    }).expect(200);
    await cohort('youth-meeting', { kind: 'group', study_year: 14 }).expect(200);
    await assign('m-servant-4', {
      kind: 'membership',
      person_ref: 'servant-4',
      cohort_ref: 'youth-meeting',
    }).expect(200);
    expect(await stage('servant-4')).toBe('servant');
  });

  it('an assignment before its person or cohort is kept (202) and applied when they arrive', async () => {
    const early = await assign('a-early', {
      kind: 'servant',
      person_ref: 'late-servant',
      cohort_ref: 'late-class',
      permissions: ['view'],
    }).expect(202);
    expect(early.body).toMatchObject({ state: 'waiting_for_person' });
    await person('late-servant', { name: 'بيشوي سمير حنا' });
    await expect(
      stored((tx) => tx.pendingRecord.findFirstOrThrow({ where: { ref: 'a-early' } })),
    ).resolves.toMatchObject({ waitsKind: 'cohort', waitsRef: 'late-class' });

    await cohort('late-class', { study_year: 4 }).expect(200);
    await expect(stored((tx) => tx.pendingRecord.count())).resolves.toBe(0);
    await person('kid', { gender: 'male' });
    await assign('m-kid', {
      kind: 'membership',
      person_ref: 'kid',
      cohort_ref: 'late-class',
    }).expect(200);
    expect(await may('late-servant', 'kid')).toBe(true);
    // No study year on the person: the membership alone gave him his stage.
    expect(await stage('kid')).toBe('primary');
  });

  it('an older assignment changes nothing', async () => {
    await church();
    await assign('a-servant-4', {
      kind: 'servant',
      person_ref: 'servant-4',
      cohort_ref: 'class-4a',
      permissions: ['view'],
      updated_at: '2026-11-21T10:00:00Z',
    }).expect(200);
    const late = await assign('a-servant-4', {
      kind: 'servant',
      person_ref: 'servant-4',
      cohort_ref: 'class-4a',
      deleted: true,
      updated_at: '2026-11-21T08:00:00Z',
    }).expect(200);
    expect(late.body).toMatchObject({ applied: false, state: null });
    expect(await may('servant-4', 'boy-4')).toBe(true);
  });

  it('refuses a servant without a cohort and an unknown permission with 422', async () => {
    await assign('a-x', { kind: 'servant', person_ref: 'p', permissions: ['view'] }).expect(422);
    await assign('a-y', {
      kind: 'servant',
      person_ref: 'p',
      cohort_ref: 'c',
      permissions: ['delete_everything'],
    }).expect(422);
    await cohort('c', { kind: 'school' }).expect(422);
  });
});
